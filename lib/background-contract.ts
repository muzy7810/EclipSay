import { z } from 'zod';
export const backgroundEntrySchema = z.object({ id: z.string().uuid(), text: z.string().trim().min(1).max(3000), personalAction: z.string().max(2000).default(''), result: z.string().max(2000).default(''), sourceIds: z.array(z.string().uuid()).min(1).max(20), clarifications: z.array(z.string().max(300)).max(10).default([]) }).strict();
export type BackgroundEntry = z.infer<typeof backgroundEntrySchema>;
export const backgroundFieldsSchema = z.object({ education: z.array(backgroundEntrySchema).max(50), experiences: z.array(backgroundEntrySchema).max(50), skills: z.array(backgroundEntrySchema).max(50) }).strict();
export type BackgroundFields = z.infer<typeof backgroundFieldsSchema>;
export type BackgroundSource = {
    id: string;
    text: string;
    source_kind: 'uploaded' | 'pasted' | 'user_edited';
};
export type BackgroundProfile = BackgroundFields & {
    id: string;
    version: number;
    status: 'draft' | 'confirmed';
    created_at: string;
    updated_at: string;
};
export type BackgroundDetail = {
    profile: BackgroundProfile;
    sources: BackgroundSource[];
};
export type BackgroundSnapshot = BackgroundFields & {
    profileId: string;
    profileVersion: number;
    sources: BackgroundSource[];
};
export const INTERVIEW_FOCUS = ['overview', 'action', 'result', 'challenge', 'tradeoff', 'learning', 'clarification'] as const;
export type InterviewFocus = typeof INTERVIEW_FOCUS[number];
export type InterviewQuestion = {
    id: string;
    question: string;
    sourceRefs: string[];
    focus: InterviewFocus;
    turnIndex: number;
};
