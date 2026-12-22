/**
 * Runs `start` once, when the element comes near the screen. A map is a large download, so one further down a page
 * waits until it is wanted. On a phone it also waits until the page has loaded and the browser is idle, so the
 * words are on screen first. A touch on the element starts it at once. Returns a function that calls it off.
 */
export function whenNear(el: Element, start: () => void): () => void {
  let done = false;
  let idle: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    done = true;
    near.disconnect();
    el.removeEventListener("pointerdown", go);
    window.removeEventListener("load", whenIdle);
    if (idle !== undefined) window.cancelIdleCallback(idle);
    clearTimeout(timer);
  };
  function go() {
    if (done) return;
    stop();
    start();
  }
  // Safari has no requestIdleCallback.
  function whenIdle() {
    if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(go, { timeout: 2000 });
    else timer = setTimeout(go, 200);
  }
  const near = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    near.disconnect();
    if (!window.matchMedia("(max-width: 860px)").matches) go();
    else if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle);
  }, { rootMargin: "300px" });
  near.observe(el);
  el.addEventListener("pointerdown", go);
  return stop;
}
