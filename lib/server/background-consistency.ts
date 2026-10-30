import type { BackgroundSnapshot } from '@/lib/background-contract';
import { cleanBackgroundText } from '@/lib/server/background';
export type BackgroundConsistency = {
    version: 1;
    boundary: string;
    observations: Array<{
        turnIndex: number;
        sourceRefs: string[];
        backgroundQuote: string;
        answerQuote: string;
        status: 'needs_clarification' | 'insufficient_evidence';
        observation: string;
    }>;
};
/** Evidence comparison describes differences in supplied statements only. It
 * does not verify employment, outcomes, honesty or real-world performance. */
export function observeBackgroundConsistency(background: BackgroundSnapshot, turns: Array<Record<string, unknown>>): BackgroundConsistency {
    return { version: 1, boundary: '仅对照本次已确认背景与回答文本；不验证经历真伪，不判断是否撒谎，也不改变原有四维评分。', observations: turns.map((turn, index) => {
            const refs = Array.isArray(turn.evidence_refs) ? turn.evidence_refs.filter((r): r is string => typeof r === 'string') : [];
            const quotes = refs.map(ref => ref.startsWith('answer:') ? String(turns[Number(ref.slice(7))]?.confirmed_answer || '') : background.sources.find(s => s.id === ref)?.text || '').filter(Boolean);
            const backgroundQuote = cleanBackgroundText(quotes.join(' ')).slice(0, 600), answerQuote = cleanBackgroundText(String(turn.confirmed_answer || '')).slice(0, 600);
            const ownership = /团队|协助|参与|组员|team|contributor|assisted/i.test(backgroundQuote) && /独立完成|全部由我|我主导|solely|alone|I led|I built everything/i.test(answerQuote);
            const noInternship = /无实习|没有实习|no internship/i.test(backgroundQuote) && /实习期间|在.{0,15}实习|during (?:my )?internship/i.test(answerQuote);
            return { turnIndex: index, sourceRefs: refs, backgroundQuote, answerQuote, status: ownership || noInternship ? 'needs_clarification' as const : 'insufficient_evidence' as const, observation: ownership ? '背景记载包含团队或协助关系，回答中出现更强的个人归属表达。建议补充本人实际负责部分与其他成员分工，不能仅据此判断经历真伪。' : noInternship ? '背景与回答对实习场景的表述可能不同，请核对时间和素材范围；这只是待澄清点。' : '已列出本题来源与回答片段。文本不足以独立验证成果、责任范围或新增细节，建议结合可核对材料进一步说明。' };
        }) };
}
