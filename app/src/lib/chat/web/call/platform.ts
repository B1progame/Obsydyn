// iPhone and iPad give web push only to a site that was added to the Home Screen (iOS 16.4 and newer).
// iPadOS says it is a Mac, so touch points tell them apart.
export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
/** in Safari or another browser on iPhone/iPad: install first */
export const needsInstall = () => isIos() && !isStandalone();
/** the web app on the Home Screen: pop-up sign-in and links from mail do not come back to it */
export const iosApp = () => isIos() && isStandalone();
/** the small desktop app Obsydyn Lite: Google refuses its sign-in in such a window, so the normal browser does it */
export const inLite = () => "__lite" in window;
