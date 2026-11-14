import assert from 'node:assert/strict';
const modes = new Map([
  ['impromptu', '即兴表达'], ['concept', '概念解释'], ['defense', '模拟面试'],
  ['speech', '演讲'], ['ielts', '雅思口语'],
]);
const columns = ['开始周（北京时间）', '是否本周未结束', '训练模式', '语言', '开始场次', '至少答一题场次',
  '完成场次', '未完成场次', '完成率（%）', '已存题数', '已答题数',
  '可核对的计划追问数', '已存追问数', '已答追问数', '材料问完提前结束场次',
  '评分成功场次', '仅评分失败场次', '评分满分', '有有效分数的场次', '平均分'];
const nonnegative = n => Number.isSafeInteger(n) && n >= 0;
const nullableCount = n => n === null || nonnegative(n);

export function formatUsageCsv(rows) {
  assert.ok(Array.isArray(rows) && rows.length <= 130);
  const seen = new Set();
  for (const row of rows) {
    assert.ok(Array.isArray(row) && row.length === columns.length);
    const [week, partial, mode, language, started, answered, completed, unfinished, completionPct,
      questions, savedTurns, plannedFollowups, savedFollowups, answeredFollowups, early,
      scored, failed, scoreScale, scoreSamples, scoreMean] = row;
    assert.ok(typeof week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(week));
    const day = new Date(week + 'T00:00:00Z');
    assert.equal(day.getUTCDay(), 1);
    assert.equal(day.toISOString().slice(0, 10), week);
    assert.ok(typeof partial === 'boolean' && modes.has(mode) && (language === 'zh' || language === 'en'));
    assert.ok([started, answered, completed, unfinished, questions, savedTurns, scored, failed].every(nonnegative));
    assert.ok(started >= 5 && answered <= started && completed + unfinished === started
      && questions >= savedTurns && savedTurns >= answered && scored + failed <= started);
    assert.ok(typeof completionPct === 'number' && Number.isFinite(completionPct)
      && Math.abs(completionPct - completed / started * 100) <= 0.005001);
    if (mode === 'defense' || mode === 'speech') {
      assert.ok(nullableCount(plannedFollowups) && nonnegative(savedFollowups) && savedFollowups <= questions);
      assert.ok(nonnegative(answeredFollowups) && answeredFollowups <= savedFollowups && answeredFollowups <= savedTurns);
    } else assert.ok(plannedFollowups === null && savedFollowups === null && answeredFollowups === null);
    assert.ok(mode === 'defense' ? nonnegative(early) && early <= completed : early === null);
    assert.equal(scoreScale, mode === 'ielts' ? 9 : 100);
    if (scoreSamples === null) assert.equal(scoreMean, null);
    else assert.ok(nonnegative(scoreSamples) && scoreSamples >= 5 && scoreSamples <= scored
      && typeof scoreMean === 'number' && Number.isFinite(scoreMean)
      && scoreMean >= (mode === 'ielts' ? 1 : 0) && scoreMean <= scoreScale);
    const key = [week, mode, language].join(',');
    assert.ok(!seen.has(key));
    seen.add(key);
  }
  const csvRows = rows.map(([week, partial, mode, language, ...metrics]) =>
    [week, partial ? '是' : '否', modes.get(mode), language === 'zh' ? '中文' : '英文', ...metrics].join(','));
  return '\uFEFF' + [columns.join(','), ...csvRows].join('\r\n') + '\r\n';
}
