import assert from 'node:assert/strict';

// Shared by the full game settings check and the isolated two-client fixture.
export async function checkAgentModes(page, role, mp = false) {
  const thinking = role('thinking-select');
  const permission = role('permission-select');
  const help = role('permission-help');
  const options = select => select.locator('option').evaluateAll(nodes => nodes.map(o => [o.value, o.text]));
  assert.deepEqual(await options(thinking), [['low', 'Low'], ['high', 'High'], ['max', 'Max']]);
  assert.deepEqual(await options(permission), [
    ['readonly', '仅可查看'], ['workspace', '工作区内修改'], ['full', '完全权限'],
  ]);
  assert.equal(await permission.getAttribute('aria-label'), '权限模式');
  assert.equal(await permission.inputValue(), 'workspace');
  assert.equal(await page.locator('#gt-settings-agent input[type=file]').count(), 0);
  assert.equal(await page.getByText('本地语义增强', { exact: true }).count(), 0);
  const checkHelp = async pattern => assert.match(await help.textContent(), mp ? /联机仅支持只读命令/ : pattern);
  await checkHelp(/工作区内修改.*审批卡片/);
  await permission.selectOption('readonly');
  await checkHelp(/仅可查看.*拒绝/);
  for (const accept of [false, true]) {
    const dialog = page.waitForEvent('dialog').then(async warning => {
      const message = warning.message();
      if (accept) await warning.accept();
      else await warning.dismiss();
      assert.equal(warning.type(), 'confirm');
      assert.match(message, /确认启用完全权限？[\s\S]*危险操作/);
    });
    await Promise.all([dialog, permission.selectOption('full')]);
    assert.equal(await permission.inputValue(), accept ? 'full' : 'readonly');
    await checkHelp(accept ? /完全权限.*不再弹出审批.*快照/ : /仅可查看.*拒绝/);
  }
  await permission.selectOption('workspace');
  await thinking.selectOption('max');
}
