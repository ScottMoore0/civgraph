/* The island behaves the way the logo does: a graph of nodes and links.
   Hovering or focusing a node lights it and everything it connects to.
   Place-name labels are intentionally disabled. */
(function () {
  var root = document.querySelector('.constellation');
  if (!root) return;
  // The page's lifetime (R8): aborting it stops the signal loop and removes its listener.
  var pageLifetime = new AbortController();

  var signals = root.querySelector('.constellation__signals');
  var nodes = Array.prototype.slice.call(root.querySelectorAll('.cg-node'));
  var edges = Array.prototype.slice.call(root.querySelectorAll('.cg-edge'));
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  /** @param {Element} node @param {boolean} on */
  function light(node, on) {
    node.classList.toggle('is-active', on);
    var list = (node.getAttribute('data-edges') || '').split(',');
    for (var i = 0; i < list.length; i++) {
      var e = edges[parseInt(/** @type {string} */ (list[i]), 10)];
      if (e) e.classList.toggle('is-lit', on);
    }
  }

  // The nodes lead nowhere, so they are decorative: hidden from assistive technology and out of
  // the tab order (site/index.html), lit by the pointer only. A node made a link (<a>) would
  // take focus and light on it as well.
  nodes.forEach(function (node) {
    node.addEventListener('mouseenter', function () { light(node, true); });
    node.addEventListener('mouseleave', function () { light(node, false); });
    node.addEventListener('focus', function () { light(node, true); });
    node.addEventListener('blur', function () { light(node, false); });
  });

  /* Whole-island parallax intentionally disabled: the Ireland silhouette stays fixed on hover. */

  /* --- signals -------------------------------------------------------
     Small waves of dots travel across well-separated links so several parts
     of the island show the graph connections at the same time. Decorative:
     reduced-motion users lose no information. */

  if (!reduce.matches && edges.length) {
    var SVGNS = 'http://www.w3.org/2000/svg';

    /** @typedef {{ edge: Element, index: number, mx: number, my: number }} EdgeInfo  a link and its midpoint */

    /** @type {EdgeInfo[]} */
    var edgeInfo = edges.map(function (edge, index) {
      var x1 = +edge.getAttribute('x1'), y1 = +edge.getAttribute('y1');
      var x2 = +edge.getAttribute('x2'), y2 = +edge.getAttribute('y2');
      return {
        edge: edge,
        index: index,
        mx: (x1 + x2) / 2,
        my: (y1 + y2) / 2
      };
    });

    /** @param {Element} edge */
    function runSignal(edge) {
      // Every link carries its end points (site/index.html).
      var x1 = +/** @type {string} */ (edge.getAttribute('x1')), y1 = +/** @type {string} */ (edge.getAttribute('y1'));
      var x2 = +/** @type {string} */ (edge.getAttribute('x2')), y2 = +/** @type {string} */ (edge.getAttribute('y2'));
      if (Math.random() < 0.5) { var tx = x1, ty = y1; x1 = x2; y1 = y2; x2 = tx; y2 = ty; }

      var dot = document.createElementNS(SVGNS, 'circle');
      dot.setAttribute('class', 'cg-signal');
      dot.setAttribute('r', '3');
      // signals is there whenever the island is (site/index.html).
      /** @type {Element} */ (signals).appendChild(dot);

      /* Prefer GSAP for the travelling signal; retain the original
         requestAnimationFrame implementation as an offline fallback. */
      if (window.gsap) {
        // setAttribute writes the number as text.
        dot.setAttribute('cx', /** @type {string} */ (/** @type {unknown} */ (x1)));
        dot.setAttribute('cy', /** @type {string} */ (/** @type {unknown} */ (y1)));
        dot.setAttribute('opacity', '0');

        gsap.timeline({
          onComplete: function () {
            if (dot.parentNode) dot.parentNode.removeChild(dot);
          }
        })
        .to(dot, { opacity: 1, duration: .28, ease: 'power1.out' }, 0)
        .to(dot, {
          attr: { cx: x2, cy: y2 },
          duration: 1.45,
          ease: 'power1.inOut'
        }, 0)
        .to(dot, { opacity: 0, duration: .38, ease: 'power1.in' }, 1.07);
      } else {
        /** @type {number | null} */
        var start = null;
        var dur = 1450;
        /** @param {number} ts */
        function step(ts) {
          if (start === null) start = ts;
          var t = Math.min((ts - start) / dur, 1);
          var ease = t * t * (3 - 2 * t);
          dot.setAttribute('cx', (x1 + (x2 - x1) * ease).toFixed(1));
          dot.setAttribute('cy', (y1 + (y2 - y1) * ease).toFixed(1));
          dot.setAttribute('opacity', (t < 0.5 ? t * 2 : (1 - t) * 2).toFixed(2));
          if (t < 1) requestAnimationFrame(step);
          else if (dot.parentNode) dot.parentNode.removeChild(dot);
        }
        requestAnimationFrame(step);
      }
    }

    /** @param {number} count @returns {EdgeInfo[]} */
    function chooseDiverseEdges(count) {
      /** @type {EdgeInfo[]} */
      var chosen = [];
      var first = /** @type {EdgeInfo} */ (edgeInfo[Math.floor(Math.random() * edgeInfo.length)]);
      chosen.push(first);

      while (chosen.length < count && chosen.length < edgeInfo.length) {
        /** @type {EdgeInfo | null | undefined} */
        var best = null;
        var bestScore = -1;

        // Sample candidates, then choose the one furthest from all already selected.
        for (var s = 0; s < Math.min(28, edgeInfo.length * 2); s++) {
          var candidate = /** @type {EdgeInfo} */ (edgeInfo[Math.floor(Math.random() * edgeInfo.length)]);
          if (chosen.some(function (item) { return item.index === candidate.index; })) continue;

          var minDist = Infinity;
          for (var i = 0; i < chosen.length; i++) {
            var dx = candidate.mx - /** @type {EdgeInfo} */ (chosen[i]).mx;
            var dy = candidate.my - /** @type {EdgeInfo} */ (chosen[i]).my;
            minDist = Math.min(minDist, dx * dx + dy * dy);
          }
          if (minDist > bestScore) {
            bestScore = minDist;
            best = candidate;
          }
        }

        if (!best) {
          best = edgeInfo.find(function (candidate) {
            return !chosen.some(function (item) { return item.index === candidate.index; });
          });
        }
        if (!best) break;
        chosen.push(best);
      }
      return chosen;
    }

    function runWave() {
      var selected = chooseDiverseEdges(3);
      selected.forEach(function (item, i) {
        setTimeout(function () { runSignal(item.edge); }, i * 120);
      });
    }

    /** @type {number | null} */
    var timer = null;
    function schedule() {
      timer = setTimeout(function () {
        runWave();
        schedule();
      }, 1050 + Math.random() * 650);
    }

    // Stop the loop when the tab is hidden; no point animating into nothing.
    document.addEventListener('visibilitychange', function () {
      // clearTimeout ignores null.
      if (document.hidden) { clearTimeout(/** @type {number} */ (timer)); timer = null; }
      else if (!timer) schedule();
    }, { signal: pageLifetime.signal });
    pageLifetime.signal.addEventListener('abort', function () { clearTimeout(/** @type {number} */ (timer)); timer = null; });
    schedule();
  }
})();
