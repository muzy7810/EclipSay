import type { IeltsTrainingScope, IeltsTurn } from "./session";
import { part1Topics, topicSets } from "./question-bank";

const RECENT_TOPICS_KEY = "eclipsay:ielts:recent-topics-v1";

function chooseTopic<T extends { id: string }>(items: readonly T[], kind: "part1" | "part2", excludedIds: string[] = []) {
  let recent: string[] = [];
  if (typeof window !== "undefined") {
    try {
      const stored = JSON.parse(window.localStorage.getItem(RECENT_TOPICS_KEY) ?? "{}") as Record<string, unknown>;
      if (Array.isArray(stored[kind])) recent = stored[kind].filter((id): id is string => typeof id === "string").slice(-8);
    } catch { /* Storage is optional; random selection still works. */ }
  }
  const eligible = items.filter((item) => !excludedIds.includes(item.id));
  const available = eligible.filter((item) => !recent.includes(item.id));
  const pool = available.length ? available : eligible;
  const selected = pool[Math.floor(Math.random() * pool.length)];
  if (typeof window !== "undefined" && selected) {
    try {
      const stored = JSON.parse(window.localStorage.getItem(RECENT_TOPICS_KEY) ?? "{}") as Record<string, unknown>;
      window.localStorage.setItem(RECENT_TOPICS_KEY, JSON.stringify({
        ...stored,
        [kind]: [...recent.filter((id) => id !== selected.id), selected.id].slice(-8),
      }));
    } catch { /* A blocked storage write must not block practice. */ }
  }
  return selected;
}

export function createQuestionSelection(scope: IeltsTrainingScope) {
  const firstPart1 = scope === "full_mock" || scope === "part1" ? chooseTopic(part1Topics, "part1") : undefined;
  const selectedPart1Topics = firstPart1
    ? scope === "full_mock" ? [firstPart1, chooseTopic(part1Topics, "part1", [firstPart1.id])] : [firstPart1]
    : [];
  const topic = scope === "part1" ? undefined : chooseTopic(topicSets, "part2");
  const turns: IeltsTurn[] = [];
  for (const part1 of selectedPart1Topics) {
    part1.questions.forEach((question, index) => turns.push({ question, source: "question_bank", part: 1, topicId: part1.id, questionId: `${part1.id}-${index + 1}`, questionIndex: index }));
  }
  if (topic && (scope === "part2" || scope === "full_mock")) {
    turns.push({ question: topic.cue, source: "question_bank", part: 2, topicId: topic.id, questionId: `${topic.id}-cue`, questionIndex: 0, cueCardId: topic.id });
  }
  if (topic && (scope === "part3" || scope === "full_mock")) {
    topic.part3.forEach((question, index) => turns.push({ question, source: "question_bank", part: 3, topicId: topic.id, questionId: `${topic.id}-discussion-${index + 1}`, questionIndex: index }));
  }
  return {
    turns,
    questionSet: {
      part1TopicIds: selectedPart1Topics.map((item) => item.id),
      part2SetId: topic?.id,
      part3QuestionIds: turns.filter((turn) => turn.part === 3).map((turn) => turn.questionId),
    },
  };
}

export function getCueCard(id: string) {
  return topicSets.find((item) => item.id === id);
}
