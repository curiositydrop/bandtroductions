const OFF_TOPIC = /\b(calculator|crypto|casino|viagra|cialis|payday loan|seo services|essay writing)\b/i;
const MUSIC_HINT = /\b(band|music|song|guitar|drum|venue|show|album|tour|singer|metal|rock|punk|jazz|country|folk|musician)\b/i;
const MUSIC_HOST = /(youtube\.com|youtu\.be|spotify\.com|bandcamp\.com|soundcloud\.com|instagram\.com|facebook\.com|tiktok\.com|bandtroductions\.com|reverbnation\.com|audiomack\.com)/i;

export function looksLikeOffTopicPromo({ displayName = '', bio = '', website = '', mediaLink = '' } = {}) {
  const name = String(displayName || '');
  const about = String(bio || '');
  const links = [website, mediaLink].map(value => String(value || '').trim()).filter(Boolean);
  const blob = [name, about, ...links].join(' ');
  if (OFF_TOPIC.test(name) || OFF_TOPIC.test(blob)) return true;
  if (!links.length) return false;
  const onlyOffsite = links.every(link => !MUSIC_HOST.test(link));
  const shortBio = about.trim().length < 40;
  return onlyOffsite && shortBio && !MUSIC_HINT.test(blob);
}
