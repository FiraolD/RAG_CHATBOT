import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { AlertCircle, Crosshair, Loader2, MapPin, Search, Check } from 'lucide-react';

const GOOGLE_MAPS_API_KEY =
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim()
    : '';

const DEFAULT_ETHIOPIA_CENTER = { lat: 9.0192, lng: 38.7525 };

function notifyQuotaIfNeeded(err) {
  const msg = String(err?.message || err?.status || err || '');
  if (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('QuotaExceeded') ||
    msg.includes('OverQuotaMapError')
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return true;
  }
  return false;
}

function roundCoord(value) {
  return Math.round(Number(value) * 1_000_000) / 1_000_000;
}

const InnerMapPicker = ({
  lat,
  lng,
  branchName,
  initialQuery,
  onPickLocation,
  onUseFormattedAddress,
}) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const apiStatus = useApiLoadingStatus();

  const [searchQuery, setSearchQuery] = useState(initialQuery || '');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [results, setResults] = useState([]);
  const [selectedPlace, setSelectedPlace] = useState(null);
  const activeSearchKeyRef = useRef('');

  const hasPin = typeof lat === 'number' && Number.isFinite(lat) && typeof lng === 'number' && Number.isFinite(lng);

  useEffect(() => {
    setSearchQuery(initialQuery || '');
    setResults([]);
    setSelectedPlace(null);
    setSearchError('');
  }, [initialQuery]);

  // Center map on the pinned coordinate whenever lat/lng change explicitly
  useEffect(() => {
    if (!map || !hasPin) return;
    map.panTo({ lat, lng });
    const currentZoom = map.getZoom();
    if (!currentZoom || currentZoom < 15) {
      map.setZoom(16);
    }
  }, [map, hasPin, lat, lng]);

  const runPlaceSearch = useCallback(async () => {
    const q = searchQuery.trim();
    if (!q || !placesLib || searching) return;
    const key = q.toLowerCase();
    activeSearchKeyRef.current = key;
    setSearching(true);
    setSearchError('');

    try {
      const { places } = await placesLib.Place.searchByText({
        textQuery: /ethiopia/i.test(q) ? q : `${q}, Ethiopia`,
        fields: ['id', 'displayName', 'formattedAddress', 'location'],
        locationBias: hasPin ? { lat, lng } : DEFAULT_ETHIOPIA_CENTER,
        maxResultCount: 5,
        region: 'et',
        language: 'en',
      });

      if (activeSearchKeyRef.current !== key) return;
      const mapped = (places || [])
        .filter((p) => p?.location)
        .map((p) => ({
          placeId: p.id || '',
          displayName: p.displayName || q,
          formattedAddress: p.formattedAddress || '',
          lat:
            typeof p.location.lat === 'function' ? p.location.lat() : Number(p.location.lat),
          lng:
            typeof p.location.lng === 'function' ? p.location.lng() : Number(p.location.lng),
        }));

      setResults(mapped);
      if (mapped.length === 0) {
        setSearchError('No matching building or place found. Try zooming or clicking directly on the map.');
      } else {
        const first = mapped[0];
        setSelectedPlace(first);
        onPickLocation({
          lat: roundCoord(first.lat),
          lng: roundCoord(first.lng),
          placeId: first.placeId,
          formattedAddress: first.formattedAddress,
        });
        if (map) {
          map.panTo({ lat: first.lat, lng: first.lng });
          map.setZoom(17);
        }
      }
    } catch (err) {
      notifyQuotaIfNeeded(err);
      setSearchError('Could not search Google Places right now. You can still click directly on the map to drop a pin.');
    } finally {
      setSearching(false);
    }
  }, [searchQuery, placesLib, searching, hasPin, lat, lng, map, onPickLocation]);

  const handleMapClick = useCallback(
    (e) => {
      const clicked = e?.detail?.latLng;
      if (!clicked) return;
      const nextLat = roundCoord(clicked.lat);
      const nextLng = roundCoord(clicked.lng);
      setSelectedPlace(null);
      onPickLocation({
        lat: nextLat,
        lng: nextLng,
        placeId: e?.detail?.placeId || '',
        formattedAddress: '',
      });
    },
    [onPickLocation]
  );

  const handleMarkerDragEnd = useCallback(
    (e) => {
      const pos = e?.latLng;
      if (!pos) return;
      const nextLat = roundCoord(typeof pos.lat === 'function' ? pos.lat() : pos.lat);
      const nextLng = roundCoord(typeof pos.lng === 'function' ? pos.lng() : pos.lng);
      setSelectedPlace(null);
      onPickLocation({
        lat: nextLat,
        lng: nextLng,
        placeId: '',
        formattedAddress: '',
      });
    },
    [onPickLocation]
  );

  if (apiStatus === APILoadingStatus.AUTH_FAILURE || apiStatus === APILoadingStatus.FAILED) {
    return (
      <div className="flex h-[360px] flex-col items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-6 text-center dark:border-amber-900/60 dark:bg-amber-950/30">
        <AlertCircle className="h-6 w-6 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <p className="text-xs font-medium text-amber-900 dark:text-amber-200">
          Interactive Google Map failed to load. You can still enter Latitude and Longitude manually on the left.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {/* Search Google Places bar */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void runPlaceSearch();
              }
            }}
            placeholder="Search building, street, or landmark on Google Maps..."
            aria-label="Search building or place on Google Maps"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-awash-500 focus:outline-none focus:ring-2 focus:ring-awash-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>
        <button
          type="button"
          onClick={() => void runPlaceSearch()}
          disabled={searching || !placesLib || !searchQuery.trim()}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-awash-800 px-3 text-xs font-semibold text-white transition hover:bg-awash-900 disabled:opacity-50 dark:bg-awash-600 dark:hover:bg-awash-500"
        >
          {searching ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>Find on Map</span>
        </button>
      </div>

      {searchError && (
        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">{searchError}</p>
      )}

      {/* Matching place candidates */}
      {results.length > 1 && (
        <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
          {results.map((item) => {
            const active =
              selectedPlace?.placeId && selectedPlace.placeId === item.placeId;
            return (
              <button
                key={`${item.placeId}-${item.lat}-${item.lng}`}
                type="button"
                onClick={() => {
                  setSelectedPlace(item);
                  onPickLocation({
                    lat: roundCoord(item.lat),
                    lng: roundCoord(item.lng),
                    placeId: item.placeId,
                    formattedAddress: item.formattedAddress,
                  });
                  if (map) {
                    map.panTo({ lat: item.lat, lng: item.lng });
                    map.setZoom(17);
                  }
                }}
                className={`rounded-md border px-2 py-1 text-left text-[11px] transition ${
                  active
                    ? 'border-awash-600 bg-awash-50 font-semibold text-awash-900 dark:border-awash-400 dark:bg-awash-950/60 dark:text-awash-200'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-awash-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {item.displayName}
              </button>
            );
          })}
        </div>
      )}

      {/* Map Canvas */}
      <div className="relative h-[340px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-950">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={hasPin ? { lat, lng } : DEFAULT_ETHIOPIA_CENTER}
          defaultZoom={hasPin ? 16 : 12}
          gestureHandling="greedy"
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={true}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          onClick={handleMapClick}
          style={{ width: '100%', height: '100%' }}
        >
          {hasPin && (
            <AdvancedMarker
              position={{ lat, lng }}
              title={branchName || 'Selected branch location'}
              draggable={true}
              onDragEnd={handleMarkerDragEnd}
            >
              <Pin
                background="#004d99"
                borderColor="#002e5c"
                glyphColor="#ffffff"
                scale={1.2}
              />
            </AdvancedMarker>
          )}
        </GoogleMap>

        <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="pointer-events-auto inline-flex items-center gap-1.5 rounded-md border border-slate-200/90 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-soft backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200">
            <MapPin className="h-3 w-3 text-awash-700 dark:text-awash-400" aria-hidden="true" />
            {hasPin
              ? `Pinned: ${lat.toFixed(6)}, ${lng.toFixed(6)} (click map or drag pin to adjust)`
              : 'Click anywhere on the map or search above to pin exact building'}
          </span>

          {selectedPlace?.formattedAddress && onUseFormattedAddress && (
            <button
              type="button"
              onClick={() => onUseFormattedAddress(selectedPlace.formattedAddress)}
              className="pointer-events-auto inline-flex items-center gap-1 rounded-md border border-awash-300 bg-awash-50 px-2.5 py-1 text-[11px] font-semibold text-awash-900 shadow-soft hover:bg-awash-100 dark:border-awash-700 dark:bg-awash-950 dark:text-awash-200"
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>Copy map address to form</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

const AdminBranchMapPicker = ({
  lat,
  lng,
  branchName,
  initialQuery,
  onPickLocation,
  onUseFormattedAddress,
}) => {
  if (!GOOGLE_MAPS_API_KEY) {
    return (
      <div className="flex h-[340px] flex-col items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-6 text-center dark:border-slate-800 dark:bg-slate-950">
        <MapPin className="h-7 w-7 text-slate-400" aria-hidden="true" />
        <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
          Google Maps key is unavailable in this environment. You can still enter Latitude and Longitude manually in the form.
        </p>
      </div>
    );
  }

  return (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      libraries={['marker', 'places']}
      language="en"
      region="ET"
    >
      <InnerMapPicker
        lat={lat}
        lng={lng}
        branchName={branchName}
        initialQuery={initialQuery}
        onPickLocation={onPickLocation}
        onUseFormattedAddress={onUseFormattedAddress}
      />
    </APIProvider>
  );
};

export default AdminBranchMapPicker;
