import { NextResponse } from "next/server";
import { getDashboard, getPolicyDecisions } from "@/lib/server-store";
import { EARLY_WARNING_ALERTS, CAREER_PATHWAYS_DATA } from "@/lib/intelligenceData";

export const dynamic = "force-dynamic";

export async function GET() {
  const [dash, policy] = await Promise.all([getDashboard(), getPolicyDecisions()]);

  return NextResponse.json({
    status: "online",
    source: dash.source,
    generated_at: dash.generated_at,
    courses_tracked: dash.stats.courses_tracked,
    skill_gaps_identified: dash.stats.skill_gaps_identified,
    critical_deficits_count: dash.stats.critical_gaps_count,
    placement_rate: dash.stats.placement_rate,
    projected_modernized_placement_rate: "79.0%",
    total_openings: dash.stats.total_openings,
    employer_partners: dash.stats.employer_partners,
    skills: dash.skills,
    courses: dash.courses,
    districts: dash.districts,
    alerts: EARLY_WARNING_ALERTS,
    policy_actions: policy.actions,
    pathways: CAREER_PATHWAYS_DATA,
  });
}
