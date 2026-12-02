// 裝置偵測：userAgent + 功能偵測並用（iPadOS 會偽裝成 Mac）
const ua = navigator.userAgent;

const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isLine = /\bLine\//i.test(ua);
const isFB = /FBAN|FBAV|FB_IAB|FB4A/i.test(ua);
const isIG = /Instagram/i.test(ua);
const isThreads = /Barcelona|Threads/i.test(ua);
const isWeChat = /MicroMessenger/i.test(ua);

export const platform = {
  isIOS,
  isAndroid: /Android/i.test(ua),
  isLine,
  inApp: isLine || isFB || isIG || isThreads || isWeChat,
  inAppName: isLine ? 'LINE' : isFB ? 'Facebook' : isIG ? 'Instagram' : isThreads ? 'Threads' : isWeChat ? '微信' : '',
  isIOSOtherBrowser: isIOS && /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua),
  isSamsung: /SamsungBrowser/i.test(ua),
  get standalone() {
    return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  },
};
