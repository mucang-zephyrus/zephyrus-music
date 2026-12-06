import FlashLyricsPlayer from '@/components/lyric/FlashLyricsPlayer.vue';

import { registerStyle } from '../registry';

export default registerStyle({
  key: 'flashLyrics',
  label: '游离',
  component: FlashLyricsPlayer,
  overlayComponent: FlashLyricsPlayer,
  isFullScreen: true,
  theme: 'dark',
  showStyleSwitch: false
});
