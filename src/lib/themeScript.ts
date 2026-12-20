/**
 * Runs in <head> before the first paint so the saved theme is applied with
 * no flash. First visit follows the device's light/dark setting.
 */
export const THEME_KEY = "aux-theme";
/** sessionStorage: the title-screen intro already played in this tab */
export const INTRO_KEY = "aux-intro-seen";

export const THEME_SCRIPT = `(function(){try{if(sessionStorage.getItem('${INTRO_KEY}')==='1')document.documentElement.dataset.intro='seen'}catch(e){}try{var t=localStorage.getItem('${THEME_KEY}');if(t!=='light'&&t!=='dark'){t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}document.documentElement.dataset.theme=t;var c=t==='light'?'#ebe5d8':'#1d070b';var m=function(){document.querySelectorAll('meta[name="theme-color"]').forEach(function(e){e.setAttribute('content',c)})};m();document.addEventListener('DOMContentLoaded',m)}catch(e){document.documentElement.dataset.theme='dark'}})();`;
