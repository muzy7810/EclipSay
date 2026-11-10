import { publicInterviewEvidenceRefs, type BackgroundSnapshot } from '@/lib/background-contract';
import { cleanBackgroundText } from '@/lib/server/background';
export type BackgroundConsistency = {
    version: 1;
    ruleVersion: 2;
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
export function summarizeBackgroundEvidence(text: string, maximum = 600): string {
    if (text.length <= maximum) return text;
    const marker = '…【仅展示摘要，请打开完整来源与回答】';
    let prefix = text.slice(0, Math.max(0, maximum - marker.length));
    const final = prefix.charCodeAt(prefix.length - 1);
    if (final >= 0xd800 && final <= 0xdbff) prefix = prefix.slice(0, -1);
    return prefix + marker;
}
function containsQualifiedStatement(text: string): boolean {
    // Negation, reported speech and later corrections are intentionally treated
    // conservatively. A weak lexical rule must not turn them into accusations.
    return /不|没|未|并非|否认|更正|修正|纠正|引用|示例|假设|如果|例如|老师|[“”‘’"]|\b(?:not|never|no|cannot|correction|corrected|example|quoted|hypothetical|if|teacher)\b|n['’]t|\b(?:said|says|denied)\b/i.test(text);
}
/** Evidence comparison describes supplied statements only. It never verifies
 * employment, outcomes or honesty, and the four scoring dimensions are unchanged. */
export function observeBackgroundConsistency(background: BackgroundSnapshot, turns: Array<Record<string, unknown>>): BackgroundConsistency {
    return { version: 1, ruleVersion: 2, boundary: '仅对照本次已确认背景与回答全文；不验证经历真伪，不判断是否撒谎，也不改变原有四维评分。长片段仅显示明确标注的摘要，可打开完整来源与回答。', observations: turns.map((turn, index) => {
        const refs = publicInterviewEvidenceRefs(Array.isArray(turn.evidence_refs) ? turn.evidence_refs.filter((r): r is string => typeof r === 'string') : []);
        const quotes = refs.map(ref => ref.startsWith('answer:') ? String(turns[Number(ref.slice(7))]?.confirmed_answer || '') : background.sources.find(s => s.id === ref)?.text || '').filter(Boolean);
        const completeBackground = cleanBackgroundText(quotes.join(' '));
        const completeAnswer = cleanBackgroundText(String(turn.confirmed_answer || ''));
        const qualified = containsQualifiedStatement(completeAnswer);
        const ownership = !qualified && !containsQualifiedStatement(completeBackground)
            && /团队|协助|参与|组员|\b(?:team|contributor|assisted)\b/i.test(completeBackground)
            && /独立完成|全部由我|我主导|\b(?:solely|alone)\b|\bI led\b|\bI built everything\b/i.test(completeAnswer);
        const noInternship = !qualified && !/不是没有|并非没有|更正|修正|纠正|[“”"]|\b(?:correction|quoted|example)\b/i.test(completeBackground)
            && /无实习|没有实习|\bno internship\b/i.test(completeBackground)
            && /实习期间|在.{0,15}实习|during (?:my )?internship/i.test(completeAnswer);
        return {
            turnIndex: index, sourceRefs: refs,
            backgroundQuote: summarizeBackgroundEvidence(completeBackground),
            answerQuote: summarizeBackgroundEvidence(completeAnswer),
            status: ownership || noInternship ? 'needs_clarification' as const : 'insufficient_evidence' as const,
            observation: ownership ? '背景记载包含团队或协助关系，回答全文中出现未带否定或引用限定的更强个人归属表达。建议核对本人实际负责部分与其他成员分工，不能仅据此判断经历真伪。'
                : noInternship ? '背景与回答全文对实习场景的表述可能不同，请核对时间和素材范围；这只是待澄清点。'
                : qualified ? '回答全文包含否定、引用、假设或更正等限定，不能把其中的肯定词片段当作个人声称。现有文本不足以据此提示背景冲突，请结合完整来源与回答理解。'
                : '已列出本题来源与回答片段。文本不足以独立验证成果、责任范围或新增细节，建议结合完整来源与回答进一步说明。',
        };
    }) };
}
