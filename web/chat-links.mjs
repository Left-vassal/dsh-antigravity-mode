const chatId = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
export const chatLink = id => 'antigravity-chat://chat/' + id;
export const chatLinks = () => new RegExp(
  'antigravity-chat://chat/(' + chatId + ')(?![a-z0-9_/-])' +
  '|@会话\\{(' + chatId + ')\\}' +
  '|@对话「[^」\\r\\n]*」\\(id:(' + chatId + ')\\)',
  'g'
);
export const chatIdFromMatch = match => match?.[1] || match?.[2] || match?.[3] || '';
export function extractChatIds(text) {
  return Array.from(String(text || '').matchAll(chatLinks()), chatIdFromMatch).filter(Boolean);
}
export function formatChatMention(id, title = '新对话') {
  const safeTitle = String(title || '新对话').replace(/[「」\r\n]/g, ' ').trim() || '新对话';
  return `@对话「${safeTitle}」(id:${id})`;
}
