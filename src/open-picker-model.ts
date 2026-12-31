export type OpenPickerBrief = {
  id: string;
  slug: string;
  status: string;
  reviewState: "new" | "submitted" | "changed" | null;
  activeRun: { id: string; attempt: number } | null;
  claim: { live: boolean; sessionId: string | null; hostRef: string; lastSeenAt: string } | null;
  resume?: { sessionId: string; hostRef: string } | null;
};

export type OpenPickerTone = "ok" | "accent" | "warn" | "dim" | "bad" | "text";

export type OpenPickerChoice = {
  kind: "brief" | "new";
  briefId: string | null;
  label: string;
  badge: string;
  meta: string;
  plainLabel: string;
  tone: OpenPickerTone;
  disabled: boolean;
  reason?: string;
};

function briefTone(brief: OpenPickerBrief): OpenPickerTone {
  if (brief.activeRun) return "accent";
  if (brief.status === "ready") return "ok";
  if (brief.reviewState === "changed") return "warn";
  if (brief.reviewState === "submitted") return "accent";
  return "dim";
}

function briefChoice(brief: OpenPickerBrief, takeover: boolean): OpenPickerChoice {
  const state = brief.status === "draft" ? `draft (${brief.reviewState ?? "new"})` : brief.status;
  const claim = brief.claim?.live
    ? `busy ${brief.claim.sessionId ?? "pending"} (${brief.claim.hostRef})`
    : "";
  const resume = brief.resume
    ? `resume ${brief.resume.hostRef} ${brief.resume.sessionId.slice(0, 8)}`
    : "";
  const run = brief.activeRun ? `active run #${brief.activeRun.attempt}` : "";
  const meta = [run, resume, claim].filter(Boolean).join(" · ");
  const disabled = Boolean(brief.claim?.live) && !takeover;
  const plainLabel = `${brief.slug} [${state}${run ? `, ${run}` : ""}${claim ? `, ${claim}` : ""}${resume ? `, ${resume}` : ""}]`;
  return {
    kind: "brief",
    briefId: brief.id,
    label: brief.slug,
    badge: brief.status === "draft" ? `draft · ${brief.reviewState ?? "new"}` : brief.status,
    meta,
    plainLabel,
    tone: briefTone(brief),
    disabled,
    reason: disabled
      ? `Brief ${brief.slug} is busy with another live session; pass --takeover to override.`
      : undefined,
  };
}

export function buildOpenPickerChoices(
  briefs: OpenPickerBrief[],
  options: { takeover?: boolean } = {},
): OpenPickerChoice[] {
  const takeover = Boolean(options.takeover);
  return [
    ...briefs.map((brief) => briefChoice(brief, takeover)),
    {
      kind: "new",
      briefId: null,
      label: "[+] New brief",
      badge: "new",
      meta: "start a seed briefing",
      plainLabel: "[+] New brief",
      tone: "accent",
      disabled: false,
    },
  ];
}

export function firstEnabledChoice(choices: OpenPickerChoice[]): number {
  return choices.findIndex((choice) => !choice.disabled);
}

export function moveOpenPickerSelection(
  choices: OpenPickerChoice[],
  current: number,
  delta: number,
): number {
  if (!choices.length) return -1;
  let index = current;
  for (let count = 0; count < choices.length; count += 1) {
    index = ((index < 0 ? 0 : index) + delta + choices.length) % choices.length;
    if (!choices[index].disabled) return index;
  }
  return current;
}
