const assert = require('node:assert/strict');
const test = require('node:test');
const { ESLint } = require('eslint');

test('lint catches classic-script mistakes and unhandled promise chains', async () => {
  const [report] = await new ESLint().lintText(`
    function run() {
      const stale = 1;
      browserResult.then(() => window.close());
      return;
      document.body.remove();
    }
    run();
  `, { filePath: 'pip-controller.js' });
  assert.deepEqual(report.messages.map(item => item.ruleId).sort(), [
    'no-restricted-syntax', 'no-undef', 'no-unreachable', 'no-unused-vars',
  ]);
});
