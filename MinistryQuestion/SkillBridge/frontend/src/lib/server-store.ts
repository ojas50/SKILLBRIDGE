// Server-side data layer for the production Next.js API routes.
//
// The FastAPI prototype under /backend remains the reference implementation,
// but the deployed app uses these route handlers. This module mirrors the
// FastAPI storage contract and keeps a small mutation store so course updates,
// employer registrations, curriculum audits and policy approvals survive a
// reload (and a dev-server restart when file persistence is available).
//
// Persistence model:
//   - Local / `next start`: JSON file at frontend/.data/skillbridge-store.json
//   - Vercel: in-memory only (serverless filesystem is ephemeral). A production
//     database/KV is tracked as a follow-up in Taskflow.md.
//
// Read-only datasets still come from live-data.ts (Remotive + curated fallback),
// so API responses stay numerically consistent with the UI catalog.

import { promises as fs } from "node:fs";
import path from "node:path";

import {
  CAREER_PATHWAYS_DATA,
  COURSES_CATALOG,
  DISTRICT_INTELLIGENCE_DATA,
  EMPLOYER_PARTNERS_DATA,
  POLICY_DECISIONS_DATA,
  SKILL_INTELLIGENCE_DATA,
  type CareerPathway,
  type CourseData,
  type DistrictIntelligence,
  type EmployerPartner,
  type GovernmentPolicyAction,
  type SkillItem,
} from "./intelligenceData";
import { getLiveDataset, type LiveDataset } from "./live-data";

const DATA_DIR = process.env.SKILLBRIDGE_DATA_DIR ?? path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "skillbridge-store.json");
const FILE_PERSISTENCE = !process.env.VERCEL;

export const PERSISTENCE_MODE: "file" | "memory" = FILE_PERSISTENCE ? "file" : "memory";

interface CourseOverride {
  alignmentScore: number;
  decisionStatus: CourseData["decisionStatus"];
  activeSkills: string[];
  missingSkills: string[];
  lastReviewed: string;
}

interface AuditRecord {
  id: number;
  course_name: string;
  target_job_role: string;
  alignment_score: number;
  status: string;
  created_at: string;
}

interface StoreState {
  version: 1;
  courseOverrides: Record<string, CourseOverride>;
  employers: EmployerPartner[];
  audits: AuditRecord[];
  policyApprovals: Record<string, boolean>;
}

interface GlobalStore {
  __skillbridgeStore?: StoreState;
  __skillbridgeStoreLoad?: Promise<StoreState>;
}

const globalStore = globalThis as typeof globalThis & GlobalStore;

function emptyState(): StoreState {
  return {
    version: 1,
    courseOverrides: {},
    employers: [],
    audits: [],
    policyApprovals: {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeState(raw: unknown): StoreState {
  const state = emptyState();
  if (!isRecord(raw)) return state;

  if (isRecord(raw.courseOverrides)) {
    for (const [id, value] of Object.entries(raw.courseOverrides)) {
      if (!isRecord(value)) continue;
      if (
        typeof value.alignmentScore !== "number" ||
        typeof value.decisionStatus !== "string" ||
        !Array.isArray(value.activeSkills) ||
        !Array.isArray(value.missingSkills) ||
        typeof value.lastReviewed !== "string"
      ) {
        continue;
      }
      state.courseOverrides[id] = {
        alignmentScore: clamp(Math.round(value.alignmentScore), 0, 100),
        decisionStatus: value.decisionStatus as CourseData["decisionStatus"],
        activeSkills: value.activeSkills.filter((s): s is string => typeof s === "string"),
        missingSkills: value.missingSkills.filter((s): s is string => typeof s === "string"),
        lastReviewed: value.lastReviewed,
      };
    }
  }

  if (Array.isArray(raw.employers)) {
    state.employers = raw.employers.filter(
      (e): e is EmployerPartner =>
        isRecord(e) &&
        typeof e.id === "number" &&
        typeof e.name === "string" &&
        typeof e.industry === "string" &&
        typeof e.location === "string" &&
        typeof e.partnershipTier === "string" &&
        typeof e.openings === "number" &&
        typeof e.hired === "number" &&
        typeof e.satisfactionRate === "number" &&
        Array.isArray(e.skillsNeeded) &&
        typeof e.validatedCoursesCount === "number" &&
        Array.isArray(e.topRequestedSkills)
    );
  }

  if (Array.isArray(raw.audits)) {
    state.audits = raw.audits.filter(
      (a): a is AuditRecord =>
        isRecord(a) &&
        typeof a.id === "number" &&
        typeof a.course_name === "string" &&
        typeof a.alignment_score === "number" &&
        typeof a.created_at === "string"
    );
  }

  if (isRecord(raw.policyApprovals)) {
    for (const [id, value] of Object.entries(raw.policyApprovals)) {
      if (typeof value === "boolean") state.policyApprovals[id] = value;
    }
  }

  return state;
}

async function loadState(): Promise<StoreState> {
  if (globalStore.__skillbridgeStore) return globalStore.__skillbridgeStore;

  if (!globalStore.__skillbridgeStoreLoad) {
    globalStore.__skillbridgeStoreLoad = (async () => {
      if (!FILE_PERSISTENCE) return emptyState();
      try {
        const raw = await fs.readFile(DATA_FILE, "utf8");
        return normalizeState(JSON.parse(raw));
      } catch {
        return emptyState();
      }
    })();
  }

  const state = await globalStore.__skillbridgeStoreLoad;
  globalStore.__skillbridgeStore = state;
  return state;
}

async function saveState(state: StoreState): Promise<void> {
  globalStore.__skillbridgeStore = state;
  if (!FILE_PERSISTENCE) return;

  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(DATA_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch (err) {
    // A failed write must not break the request; the in-memory state is still valid.
    console.error("[server-store] failed to persist state", err);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((v) => v.trim()).filter(Boolean)));
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

const LEGACY_TO_DECISION: Record<string, CourseData["decisionStatus"]> = {
  aligned: "ALIGNED",
  "update needed": "UPDATE REQUIRED",
  "update required": "UPDATE REQUIRED",
  oversupplied: "OBSOLETE / OVERSUPPLIED",
  obsolete: "OBSOLETE / OVERSUPPLIED",
  emerging: "EMERGING / HIGH PRIORITY",
  "emerging / high priority": "EMERGING / HIGH PRIORITY",
};

export function isAllowedCourseStatus(status: string): boolean {
  return Boolean(LEGACY_TO_DECISION[status.trim().toLowerCase()]);
}

function decisionStatusFromLegacy(status: string): CourseData["decisionStatus"] | undefined {
  return LEGACY_TO_DECISION[status.trim().toLowerCase()];
}

function legacyStatusFromDecision(status: CourseData["decisionStatus"]): string {
  switch (status) {
    case "ALIGNED":
      return "Aligned";
    case "UPDATE REQUIRED":
      return "Update Needed";
    case "EMERGING / HIGH PRIORITY":
      return "Emerging";
    default:
      return "Oversupplied";
  }
}

export interface LegacyCourse {
  id: number;
  name: string;
  provider: string;
  duration: string;
  enrolled: number;
  placement: number;
  alignment: number;
  status: string;
  skills: string[];
  curriculum_summary?: string;
  missing_skills?: string[];
  last_reviewed?: string;
}

export interface LegacyEmployer {
  id: number;
  name: string;
  industry: string;
  openings: number;
  skills_needed: string[];
  satisfaction: number;
  hired: number;
  location: string;
  partnership_tier: string;
}

function applyCourseOverride(course: CourseData, override?: CourseOverride): CourseData {
  if (!override) return course;
  return {
    ...course,
    alignmentScore: override.alignmentScore,
    decisionStatus: override.decisionStatus,
    activeSkills: override.activeSkills,
    missingSkills: override.missingSkills,
    lastReviewed: override.lastReviewed,
  };
}

function toLegacyCourse(course: CourseData): LegacyCourse {
  return {
    id: course.id,
    name: course.name,
    provider: course.provider,
    duration: course.duration,
    enrolled: course.enrolled,
    placement: course.placementRate,
    alignment: course.alignmentScore,
    status: legacyStatusFromDecision(course.decisionStatus),
    skills: course.activeSkills,
    curriculum_summary: course.scoreExplanation,
    missing_skills: course.missingSkills,
    last_reviewed: course.lastReviewed,
  };
}

function toLegacyEmployer(employer: EmployerPartner): LegacyEmployer {
  return {
    id: employer.id,
    name: employer.name,
    industry: employer.industry,
    openings: employer.openings,
    skills_needed: employer.skillsNeeded,
    satisfaction: employer.satisfactionRate,
    hired: employer.hired,
    location: employer.location,
    partnership_tier: employer.partnershipTier,
  };
}

interface DatasetMeta {
  source: LiveDataset["source"];
  generated_at: string;
}

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------

export interface CoursesResponse extends DatasetMeta {
  courses: CourseData[];
  total: number;
}

export async function getCourses(search?: string, status?: string): Promise<CoursesResponse> {
  const [live, state] = await Promise.all([getLiveDataset(), loadState()]);

  let courses = live.courses.map((c) => applyCourseOverride(c, state.courseOverrides[String(c.id)]));

  if (search && search.trim()) {
    const term = search.trim().toLowerCase();
    courses = courses.filter((c) =>
      [c.name, c.code, ...c.activeSkills, ...c.missingSkills].some((value) =>
        value.toLowerCase().includes(term)
      )
    );
  }

  if (status && status.trim() && status.trim().toLowerCase() !== "all") {
    const wanted = decisionStatusFromLegacy(status);
    if (wanted) courses = courses.filter((c) => c.decisionStatus === wanted);
  }

  courses.sort((a, b) => b.alignmentScore - a.alignmentScore);

  return {
    source: live.source,
    generated_at: live.generated_at,
    courses,
    total: courses.length,
  };
}

export async function getCourseById(
  id: number
): Promise<(DatasetMeta & { course: CourseData }) | null> {
  const data = await getCourses();
  const course = data.courses.find((c) => c.id === id);
  if (!course) return null;
  return { source: data.source, generated_at: data.generated_at, course };
}

export interface CourseUpdateInput {
  status: string;
  alignment: number;
  added_skills: string[];
}

export async function updateCourse(
  id: number,
  input: CourseUpdateInput
): Promise<LegacyCourse | null> {
  const data = await getCourses();
  const course = data.courses.find((c) => c.id === id);
  if (!course) return null;

  const state = await loadState();
  const added = uniqueStrings(input.added_skills ?? []);
  const decisionStatus = decisionStatusFromLegacy(input.status) ?? course.decisionStatus;

  const override: CourseOverride = {
    alignmentScore: clamp(Math.round(input.alignment), 0, 100),
    decisionStatus,
    activeSkills: uniqueStrings([...course.activeSkills, ...added]),
    missingSkills: course.missingSkills.filter((skill) => !added.includes(skill)),
    lastReviewed: today(),
  };

  state.courseOverrides[String(id)] = override;
  await saveState(state);

  return toLegacyCourse(applyCourseOverride(course, override));
}

// ---------------------------------------------------------------------------
// Employers
// ---------------------------------------------------------------------------

export interface EmployersResponse extends DatasetMeta {
  employers: EmployerPartner[];
  total: number;
}

export async function getEmployers(): Promise<EmployersResponse> {
  const [live, state] = await Promise.all([getLiveDataset(), loadState()]);
  const employers = [...state.employers, ...live.employers].sort((a, b) => b.openings - a.openings);

  return {
    source: live.source,
    generated_at: live.generated_at,
    employers,
    total: employers.length,
  };
}

export interface NewEmployerInput {
  name: string;
  industry: string;
  openings: number;
  skills_needed: string[];
  location?: string;
}

export async function addEmployer(
  input: NewEmployerInput
): Promise<{ partner: EmployerPartner; legacy: LegacyEmployer }> {
  const [live, state] = await Promise.all([getLiveDataset(), loadState()]);

  const nextId =
    Math.max(
      0,
      ...live.employers.map((e) => e.id),
      ...state.employers.map((e) => e.id)
    ) + 1;

  const skills = uniqueStrings(input.skills_needed ?? []);
  const partner: EmployerPartner = {
    id: nextId,
    name: input.name.trim(),
    industry: input.industry.trim(),
    location: input.location?.trim() || "Maharashtra",
    partnershipTier: "Tier 2 Gold",
    openings: Math.max(0, Math.round(input.openings)),
    hired: 0,
    satisfactionRate: 80,
    skillsNeeded: skills,
    validatedCoursesCount: 0,
    topRequestedSkills: skills.slice(0, 3),
  };

  state.employers.unshift(partner);
  await saveState(state);

  return { partner, legacy: toLegacyEmployer(partner) };
}

// ---------------------------------------------------------------------------
// Skill gaps + simulation
// ---------------------------------------------------------------------------

export interface SkillGapsResponse extends DatasetMeta {
  skills: SkillItem[];
  total: number;
}

export async function getSkillGaps(): Promise<SkillGapsResponse> {
  const live = await getLiveDataset();
  return {
    source: live.source,
    generated_at: live.generated_at,
    skills: live.skills,
    total: live.skills.length,
  };
}

export interface SkillSimulationInput {
  skill_id: number;
  added_capacity_seats: number;
  curriculum_upgrade?: boolean;
}

export interface SkillSimulationResult {
  skill_id: number;
  skill_name: string;
  original_gap: number;
  projected_gap: number;
  gap_reduction_percent: number;
  new_severity: string;
  projected_placements: number;
  summary_message: string;
}

export async function simulateSkillGap(
  input: SkillSimulationInput
): Promise<SkillSimulationResult | null> {
  const { skills } = await getSkillGaps();
  const target = skills.find((s) => s.id === input.skill_id);
  if (!target) return null;

  const originalGap = target.gap;
  const demand = target.demandScore;
  const supply = target.supplyScore;
  const seats = Math.max(0, input.added_capacity_seats);

  let supplyBoost = Math.min(45, Math.round((seats / 50) * 7.5));
  if (input.curriculum_upgrade ?? true) supplyBoost += 6;

  const newSupply = Math.min(demand, supply + supplyBoost);
  const projectedGap = Math.max(2, demand - newSupply);
  const oversupplied = originalGap <= 0;
  const gapReduction = oversupplied
    ? 0
    : round1(((originalGap - projectedGap) / originalGap) * 100);

  const newSeverity = projectedGap < 20 ? "Low" : projectedGap < 38 ? "Medium" : "High";
  const projectedPlacements = Math.round(
    seats * ((input.curriculum_upgrade ?? true) ? 0.84 : 0.62)
  );

  const summaryMessage = oversupplied
    ? `${target.skill} is already oversupplied (gap ${originalGap}). Adding ${seats} seats would increase surplus capacity; consider reallocating seats to a deficit skill instead.`
    : `Adding ${seats} training seats and ${
        input.curriculum_upgrade ?? true ? "updating the curriculum" : "keeping the current curriculum"
      } closes the deficit by ${gapReduction}%, dropping severity from ${target.priority} to ${newSeverity}.`;

  return {
    skill_id: target.id,
    skill_name: target.skill,
    original_gap: originalGap,
    projected_gap: projectedGap,
    gap_reduction_percent: gapReduction,
    new_severity: newSeverity,
    projected_placements: projectedPlacements,
    summary_message: summaryMessage,
  };
}

// ---------------------------------------------------------------------------
// Curriculum audit
// ---------------------------------------------------------------------------

export interface CurriculumAuditInput {
  course_name: string;
  target_job_role: string;
  syllabus_text: string;
}

export interface CurriculumAuditResult {
  audit_id: number;
  course_name: string;
  target_job_role: string;
  alignment_score: number;
  status: string;
  detected_strengths: string[];
  critical_missing_skills: string[];
  outdated_modules_found: string[];
  actionable_recommendations: string[];
  estimated_placement_boost: string;
}

export async function runCurriculumAudit(
  input: CurriculumAuditInput
): Promise<CurriculumAuditResult> {
  const textLower = input.syllabus_text.toLowerCase();

  const keywordsDatabase: Record<string, string[]> = {
    Cloud: ["aws", "azure", "docker", "kubernetes", "terraform", "ci/cd", "linux", "cloud security", "microservices"],
    Web: ["react", "next.js", "typescript", "tailwind", "node.js", "rest api", "graphql", "testing", "postgresql"],
    AI: ["python", "pytorch", "transformers", "llm", "rag", "langchain", "embeddings", "pandas", "mlops"],
    Cyber: ["network security", "soc", "siem", "ethical hacking", "incident response", "firewalls", "wireshark"],
    Data: ["sql", "spark", "kafka", "dbt", "python", "data warehouse", "etl", "airflow", "snowflake"],
  };

  let matchedDomain = "Web";
  for (const domain of Object.keys(keywordsDatabase)) {
    const needle = domain.toLowerCase();
    if (
      input.target_job_role.toLowerCase().includes(needle) ||
      input.course_name.toLowerCase().includes(needle)
    ) {
      matchedDomain = domain;
      break;
    }
  }

  const targetKeywords = keywordsDatabase[matchedDomain] ?? keywordsDatabase.Web;
  const foundKeywords = targetKeywords.filter((kw) => textLower.includes(kw));
  const missingKeywords = targetKeywords.filter((kw) => !textLower.includes(kw));

  const outdatedTokens = ["jquery", "php 5", "flash", "vb.net", "pascal", "perl", "windows xp", "subversion", "ms frontpage"];
  const outdatedFound = outdatedTokens.filter((token) => textLower.includes(token)).map((t) => t.replace(/\b\w/g, (c) => c.toUpperCase()));

  const matchRatio = targetKeywords.length ? foundKeywords.length / targetKeywords.length : 0.5;
  const rawScore = Math.round(matchRatio * 90) + (outdatedFound.length ? -15 : 10);
  const score = clamp(rawScore, 25, 96);
  const status = score >= 80 ? "Aligned" : score >= 55 ? "Update Needed" : "Critically Outdated";

  const recommendations: string[] = [];
  if (missingKeywords.length) {
    recommendations.push(
      `Add dedicated module units for: ${missingKeywords.slice(0, 3).map((k) => k.replace(/\b\w/g, (c) => c.toUpperCase())).join(", ")}.`
    );
  }
  if (outdatedFound.length) {
    recommendations.push(
      `Remove deprecated topics (${outdatedFound.join(", ")}) to free up 20+ teaching hours for cloud-native tools.`
    );
  }
  recommendations.push("Incorporate hands-on capstone project with industry-standard Git pull request workflow.");
  recommendations.push("Integrate 2 mock assessment vouchers for recognized industry certifications.");

  const state = await loadState();
  const auditId =
    Math.max(0, ...state.audits.map((a) => a.id)) + 1;
  state.audits.unshift({
    id: auditId,
    course_name: input.course_name.trim(),
    target_job_role: input.target_job_role.trim(),
    alignment_score: score,
    status,
    created_at: new Date().toISOString(),
  });
  state.audits = state.audits.slice(0, 100);
  await saveState(state);

  return {
    audit_id: auditId,
    course_name: input.course_name.trim(),
    target_job_role: input.target_job_role.trim(),
    alignment_score: score,
    status,
    detected_strengths: foundKeywords.length
      ? foundKeywords.map((k) => k.replace(/\b\w/g, (c) => c.toUpperCase()))
      : ["Core Fundamentals"],
    critical_missing_skills: missingKeywords
      .slice(0, 4)
      .map((k) => k.replace(/\b\w/g, (c) => c.toUpperCase())),
    outdated_modules_found: outdatedFound,
    actionable_recommendations: recommendations,
    estimated_placement_boost: "+18% to +26% post-revision",
  };
}

// ---------------------------------------------------------------------------
// Policy decisions
// ---------------------------------------------------------------------------

export interface PolicyDecisionsResponse {
  actions: GovernmentPolicyAction[];
  total: number;
  approved: number;
  pending: number;
}

export async function getPolicyDecisions(): Promise<PolicyDecisionsResponse> {
  const state = await loadState();
  const actions = POLICY_DECISIONS_DATA.map((action) => ({
    ...action,
    approved: state.policyApprovals[String(action.id)] ?? action.approved,
  }));

  return {
    actions,
    total: actions.length,
    approved: actions.filter((a) => a.approved).length,
    pending: actions.filter((a) => !a.approved).length,
  };
}

export async function authorizePolicy(
  id: number,
  approved?: boolean
): Promise<GovernmentPolicyAction | null> {
  const action = POLICY_DECISIONS_DATA.find((a) => a.id === id);
  if (!action) return null;

  const state = await loadState();
  const nextApproved = typeof approved === "boolean" ? approved : !(state.policyApprovals[String(id)] ?? action.approved);
  state.policyApprovals[String(id)] = nextApproved;
  await saveState(state);

  return { ...action, approved: nextApproved };
}

// ---------------------------------------------------------------------------
// Read models used by the remaining pages
// ---------------------------------------------------------------------------

export interface DistrictsResponse extends DatasetMeta {
  districts: DistrictIntelligence[];
  total: number;
}

export async function getDistricts(): Promise<DistrictsResponse> {
  const live = await getLiveDataset();
  return {
    source: live.source,
    generated_at: live.generated_at,
    districts: live.districts,
    total: live.districts.length,
  };
}

export interface CareerPathwaysResponse {
  pathways: CareerPathway[];
  total: number;
}

export function getCareerPathways(): CareerPathwaysResponse {
  return { pathways: CAREER_PATHWAYS_DATA, total: CAREER_PATHWAYS_DATA.length };
}

export interface CapacityPlannerResponse extends DatasetMeta {
  courses: CourseData[];
  summary: {
    total_courses: number;
    required_trainers: number;
    available_trainers: number;
    trainer_gap: number;
    lab_upgrades_required: number;
    estimated_capex_lakhs: number;
  };
}

export async function getCapacityPlanner(): Promise<CapacityPlannerResponse> {
  const data = await getCourses();
  const capex = data.courses.reduce((sum, course) => {
    const match = course.equipmentRequirement.estimatedCapex.match(/₹\s*([\d.]+)/);
    return sum + (match ? Number(match[1]) : 0);
  }, 0);

  return {
    source: data.source,
    generated_at: data.generated_at,
    courses: data.courses,
    summary: {
      total_courses: data.courses.length,
      required_trainers: data.courses.reduce((sum, c) => sum + c.trainerRequirement.required, 0),
      available_trainers: data.courses.reduce((sum, c) => sum + c.trainerRequirement.available, 0),
      trainer_gap: data.courses.reduce((sum, c) => sum + c.trainerRequirement.gap, 0),
      lab_upgrades_required: data.courses.reduce((sum, c) => sum + c.equipmentRequirement.labGap.length, 0),
      estimated_capex_lakhs: round1(capex),
    },
  };
}

export interface PlacementAnalyticsResponse extends DatasetMeta {
  courses: CourseData[];
  summary: {
    total_courses: number;
    total_enrolled: number;
    total_placed: number;
    average_placement_rate: number;
    average_alignment_score: number;
  };
}

export async function getPlacementAnalytics(): Promise<PlacementAnalyticsResponse> {
  const data = await getCourses();
  const totalEnrolled = data.courses.reduce((sum, c) => sum + c.enrolled, 0);
  const totalPlaced = data.courses.reduce((sum, c) => sum + c.placed, 0);
  const averagePlacementRate = data.courses.length
    ? round1(data.courses.reduce((sum, c) => sum + c.placementRate, 0) / data.courses.length)
    : 0;
  const averageAlignment = data.courses.length
    ? round1(data.courses.reduce((sum, c) => sum + c.alignmentScore, 0) / data.courses.length)
    : 0;

  return {
    source: data.source,
    generated_at: data.generated_at,
    courses: data.courses,
    summary: {
      total_courses: data.courses.length,
      total_enrolled: totalEnrolled,
      total_placed: totalPlaced,
      average_placement_rate: averagePlacementRate,
      average_alignment_score: averageAlignment,
    },
  };
}

// ---------------------------------------------------------------------------
// Dashboard + health
// ---------------------------------------------------------------------------

export interface DashboardResponse extends DatasetMeta {
  stats: {
    courses_tracked: number;
    skill_gaps_identified: number;
    critical_gaps_count: number;
    placement_rate: string;
    total_placements: number;
    total_openings: number;
    employer_partners: number;
    active_districts: number;
  };
  skills: SkillItem[];
  courses: CourseData[];
  employers: EmployerPartner[];
  districts: DistrictIntelligence[];
}

export async function getDashboard(): Promise<DashboardResponse> {
  const [coursesData, skillsData, employersData, districtsData] = await Promise.all([
    getCourses(),
    getSkillGaps(),
    getEmployers(),
    getDistricts(),
  ]);

  const districts = districtsData.districts;
  const totalOpenings = skillsData.skills.reduce((sum, s) => sum + s.openings, 0);
  const totalPlacements = districts.reduce((sum, d) => sum + d.placedTrainees, 0);
  const criticalGaps = skillsData.skills.filter((s) => s.priority === "CRITICAL").length;
  const avgPlacement = coursesData.courses.length
    ? Math.round(
        coursesData.courses.reduce((sum, c) => sum + c.placementRate, 0) / coursesData.courses.length
      )
    : 67;

  return {
    source: coursesData.source,
    generated_at: coursesData.generated_at,
    stats: {
      courses_tracked: coursesData.courses.length,
      skill_gaps_identified: skillsData.skills.length,
      critical_gaps_count: criticalGaps,
      placement_rate: `${avgPlacement}%`,
      total_placements: totalPlacements,
      total_openings: totalOpenings,
      employer_partners: employersData.employers.length,
      active_districts: districts.length,
    },
    skills: skillsData.skills,
    courses: coursesData.courses,
    employers: employersData.employers,
    districts,
  };
}

export interface HealthResponse {
  status: "online";
  service: string;
  version: string;
  persistence: "file" | "memory";
  counts: {
    courses: number;
    skill_gaps: number;
    employers: number;
    districts: number;
    curriculum_audits: number;
  };
  generated_at: string;
}

export async function getHealth(): Promise<HealthResponse> {
  const state = await loadState();
  return {
    status: "online",
    service: "SkillBridge Intelligence API",
    version: "1.1.0",
    persistence: PERSISTENCE_MODE,
    counts: {
      courses: COURSES_CATALOG.length,
      skill_gaps: SKILL_INTELLIGENCE_DATA.length,
      employers: EMPLOYER_PARTNERS_DATA.length + state.employers.length,
      districts: DISTRICT_INTELLIGENCE_DATA.length,
      curriculum_audits: state.audits.length,
    },
    generated_at: new Date().toISOString(),
  };
}
