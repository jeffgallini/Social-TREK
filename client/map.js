/* MapLibre engine — same OpenFreeMap basemaps TREK uses (mapDefaults.ts). */
(function (global) {
  'use strict';

  var OFM_POSITRON = 'https://tiles.openfreemap.org/styles/positron';
  var OFM_DARK = 'https://tiles.openfreemap.org/styles/dark';

  function styleForTheme(theme) {
    return theme === 'dark' ? OFM_DARK : OFM_POSITRON;
  }

  function ensureWorker() {
    if (!global.maplibregl || global.__ssMapWorkerSet) return;
    global.maplibregl.setWorkerUrl('./vendor/maplibre-gl-csp-worker.js');
    global.__ssMapWorkerSet = true;
  }

  function create(container, opts) {
    ensureWorker();
    var map = new global.maplibregl.Map({
      container: container,
      style: styleForTheme(opts.theme || 'light'),
      center: opts.center || [0, 20],
      zoom: opts.zoom == null ? 2 : opts.zoom,
      attributionControl: { compact: true },
    });

    var markers = [];

    function clearMarkers() {
      markers.forEach(function (m) { m.remove(); });
      markers = [];
    }

    function fitLinks(links) {
      var located = (links || []).filter(function (l) { return l.location; });
      if (!located.length) return;
      if (located.length === 1) {
        map.easeTo({ center: [located[0].location.lng, located[0].location.lat], zoom: 12 });
        return;
      }
      var bounds = new global.maplibregl.LngLatBounds();
      located.forEach(function (l) {
        bounds.extend([l.location.lng, l.location.lat]);
      });
      map.fitBounds(bounds, { padding: 48, maxZoom: 14, duration: 0 });
    }

    function setMarkers(links, onMarkerElement) {
      clearMarkers();
      (links || []).filter(function (l) { return l.location; }).forEach(function (link) {
        var el = onMarkerElement(link);
        var marker = new global.maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([link.location.lng, link.location.lat])
          .addTo(map);
        markers.push(marker);
      });
    }

    function onClickPin(handler) {
      map.on('click', function (e) {
        handler({ lat: e.lngLat.lat, lng: e.lngLat.lng });
      });
    }

    return {
      map: map,
      setTheme: function (theme) {
        var center = map.getCenter();
        var zoom = map.getZoom();
        map.setStyle(styleForTheme(theme));
        map.once('style.load', function () {
          map.jumpTo({ center: center, zoom: zoom });
        });
      },
      resize: function () { map.resize(); },
      fitLinks: fitLinks,
      setMarkers: setMarkers,
      clearMarkers: clearMarkers,
      onClickPin: onClickPin,
      destroy: function () {
        clearMarkers();
        map.remove();
      },
    };
  }

  global.SSMap = {
    create: create,
    styleForTheme: styleForTheme,
    OFM_POSITRON: OFM_POSITRON,
    OFM_DARK: OFM_DARK,
  };
}(window));
