import assert from 'node:assert/strict';
const modes = new Set(['impromptu', 'concept', 'defense', 'speech', 'ielts']);
const columns = ['week_start_shanghai', 'mode', 'training_language', 'started', 'answered',
  'completed', 'saved_turns', 'scored', 'score_failed_without_success'];

export function formatUsageCsv(rows) {
  assert.ok(Array.isArray(rows) && rows.length <= 120);
  const seen = new Set();
  for (const row of rows) {
    assert.ok(Array.isArray(row) && row.length === columns.length);
    const [week, mode, language, started, answered, completed, savedTurns, scored, failed] = row;
    assert.ok(typeof week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(week));
    const day = new Date(week + 'T00:00:00Z');
    assert.equal(day.getUTCDay(), 1);
    assert.equal(day.toISOString().slice(0, 10), week);
    assert.ok(modes.has(mode) && (language === 'zh' || language === 'en'));
    assert.ok([started, answered, completed, savedTurns, scored, failed].every(n => Number.isSafeInteger(n) && n >= 0));
    assert.ok(started >= 5 && answered <= started && completed <= started && savedTurns >= answered && scored + failed <= started);
    const key = [week, mode, language].join(',');
    assert.ok(!seen.has(key));
    seen.add(key);
  }
  return [columns.join(','), ...rows.map(row => row.join(','))].join('\r\n') + '\r\n';
}
