import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const html = readFileSync('index.html', 'utf8');
const suite = readFileSync('customer-experience-suite.js', 'utf8');
const chat = readFileSync('direct-chat.js', 'utf8');
const ops = readFileSync('admin-operations.js', 'utf8');
const checks = [
  ['customer experience has a separate admin panel', html.includes('data-admin-panel="customer-experience"') && html.includes('baranExperienceSuiteMount')],
  ['customer experience script mounts into its dedicated panel', suite.includes('baranExperienceSuiteMount') && suite.includes('mount.append(panel)')],
  ['direct chat script is loaded with refreshed cache key', html.includes('./direct-chat.js?v=20261207-visual-refresh-v7')],
  ['direct chat has admin and customer entry points', chat.includes('openBaranDirectChatAdmin') && chat.includes('openBaranDirectChatCustomer')],
  ['customer profile opens a direct chat for the selected user', suite.includes('openBaranDirectChatAdmin(customer.id)')],
  ['both customer lists expose direct chat actions', chat.includes('"baranUserDirectoryList","opsCustomers"')],
  ['admin customer cards carry stable customer IDs for chat', ops.includes('customer-directory-item') && ops.includes('card.dataset.customerId=customer.id')],
  ['direct messages are sent through the authenticated Edge Function', chat.includes('/functions/v1/baran-direct-chat') && chat.includes('action:"send"')],
  ['customer and admin views refresh messages while visible', chat.includes('setInterval') && chat.includes('document.visibilityState!=="visible"')],
];
for (const [label, ok] of checks) {
  test(label, () => assert.equal(ok, true, label));
}
