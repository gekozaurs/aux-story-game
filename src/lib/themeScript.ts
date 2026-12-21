/**
 * Runs in <head> before the first paint so the saved theme is applied with
 * no flash. First visit follows the device's light/dark setting.
 */
export const THEME_KEY = "aux-theme";

export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem('${THEME_KEY}');if(t!=='light'&&t!=='dark'){t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}document.documentElement.dataset.theme=t;var c=t==='light'?'#ebe5d8':'#1d070b';var m=function(){document.querySelectorAll('meta[name="theme-color"]').forEach(function(e){e.setAttribute('content',c)})};m();document.addEventListener('DOMContentLoaded',m)}catch(e){document.documentElement.dataset.theme='dark'}})();`;
