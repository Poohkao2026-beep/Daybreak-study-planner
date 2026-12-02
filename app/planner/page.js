import { redirect } from "next/navigation";

export default async function PlannerShortcut({ searchParams }) {
  const { lang } = await searchParams;
  const query = lang === "en" || lang === "th" ? `?lang=${lang}` : "";
  redirect(`/planner/index.html${query}`);
}
