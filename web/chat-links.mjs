const chatId = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
export const chatLink = id => 'antigravity-chat://chat/' + id;
export const chatLinks = () => new RegExp('antigravity-chat://chat/(' + chatId + ')(?![a-z0-9_/-])|@会话\\{(' + chatId + ')\\}', 'g');
