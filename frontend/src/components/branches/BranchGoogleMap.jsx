import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  Route as RouteIcon,
  UserCheck,
  X,
} from 'lucide-react';
import { getTranslations } from '../../i18n/translations';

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

function buildSearchQueries(branch) {
  if (!branch) return [];
  if (branch.id === 'head-office') {
    return [
      'Awash Insurance S.C. Head Office, Awash Towers, Ras Abebe Aregay Street, Addis Ababa, Ethiopia',
      'Awash Towers, Ras Abebe Aregay Street, Addis Ababa, Ethiopia',
    ];
  }

  const name = String(branch.name || '').trim();
  const location = String(branch.location || '').trim();
  const isAddis = branch.category === 'addisababa';
  const cityHint = isAddis && !/addis\s*ababa/i.test(location) ? ', Addis Ababa, Ethiopia' : ', Ethiopia';

  const queries = [];
  if (name && location) {
    queries.push(`Awash Insurance ${name}, ${location}${cityHint}`);
    queries.push(`${location}${cityHint}`);
  } else if (name) {
    queries.push(`Awash Insurance ${name}${cityHint}`);
  }
  if (name) {
    const cleanCity = name
      .replace(/\b(Main|Premium|Branch|Contact\s*Office|Sub\s*Branch)\b/gi, '')
      .trim();
    if (cleanCity) {
      queries.push(`${cleanCity}${cityHint}`);
    }
  }
  return Array.from(new Set(queries.filter(Boolean)));
}

function getGoogleMapsExternalUrls(branch, resolvedLocation) {
  if (resolvedLocation?.lat != null && resolvedLocation?.lng != null) {
    const coords = `${resolvedLocation.lat},${resolvedLocation.lng}`;
    const placeParam = resolvedLocation.placeId
      ? `&query_place_id=${encodeURIComponent(resolvedLocation.placeId)}`
      : '';
    const destPlaceParam = resolvedLocation.placeId
      ? `&destination_place_id=${encodeURIComponent(resolvedLocation.placeId)}`
      : '';
    return {
      viewUrl: `https://www.google.com/maps/search/?api=1&query=${coords}${placeParam}`,
      directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${coords}${destPlaceParam}`,
    };
  }

  const fallbackQuery = encodeURIComponent(
    `${branch?.name || 'Awash Insurance'}, ${branch?.location || 'Addis Ababa'}, Ethiopia`
  );
  return {
    viewUrl: `https://www.google.com/maps/search/?api=1&query=${fallbackQuery}`,
    directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${fallbackQuery}`,
  };
}

/** Wrapper marker providing the resolved AdvancedMarkerElement reference for InfoWindow anchoring. */
const BranchAdvancedMarker = ({
  branchId,
  position,
  title,
  selected,
  zIndex,
  onMarkerClick,
  onSelectedMarkerReady,
}) => {
  const [markerRef, setMarker] = useState(null);

  const handleRef = useCallback((el) => {
    setMarker(el);
  }, []);

  useEffect(() => {
    if (selected && markerRef) {
      onSelectedMarkerReady?.(branchId, markerRef);
    }
  }, [selected, markerRef, branchId, onSelectedMarkerReady]);

  return (
    <AdvancedMarker
      ref={handleRef}
      position={position}
      title={title}
      zIndex={zIndex}
      onClick={() => {
        if (markerRef) {
          onMarkerClick?.(branchId, markerRef);
        }
      }}
    >
      <Pin
        background={selected ? '#004d99' : '#334155'}
        borderColor={selected ? '#002e5c' : '#0f172a'}
        glyphColor="#ffffff"
        scale={selected ? 1.25 : 0.95}
      />
    </AdvancedMarker>
  );
};

/** Computes and draws a driving route using the modern promise-based Route.computeRoutes SDK. */
const BranchRouteLayer = ({ origin, destination, onRouteResult, onRouteError }) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef([]);
  const lastFetchedKeyRef = useRef(null);
  const inFlightRef = useRef(null);
  const originRef = useRef(origin);
  const destinationRef = useRef(destination);
  const onRouteResultRef = useRef(onRouteResult);
  const onRouteErrorRef = useRef(onRouteError);

  useEffect(() => {
    originRef.current = origin;
    destinationRef.current = destination;
    onRouteResultRef.current = onRouteResult;
    onRouteErrorRef.current = onRouteError;
  });

  const originKey =
    origin?.lat != null && origin?.lng != null ? `${origin.lat},${origin.lng}` : '';
  const destinationKey =
    destination?.lat != null && destination?.lng != null
      ? `${destination.lat},${destination.lng}`
      : '';

  useEffect(() => {
    if (!originKey || !destinationKey) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      return;
    }

    if (!routesLib || !map) return;

    const requestKey = `${originKey}->${destinationKey}:DRIVING`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    let activePromise;
    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      activePromise = routesLib.Route.computeRoutes({
        origin: originRef.current,
        destination: destinationRef.current,
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      });
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        if (!routes || routes.length === 0) {
          onRouteErrorRef.current?.('No driving route found between these points.');
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline) => {
          polyline.setOptions({
            strokeColor: '#004d99',
            strokeWeight: 5,
            strokeOpacity: 0.9,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, 60);
        }

        onRouteResultRef.current?.({
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        notifyQuotaIfNeeded(err);
        onRouteErrorRef.current?.(
          err instanceof Error ? err.message : 'Unable to compute driving route.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destinationKey]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

/** Inner Google Map canvas responsible for Places lookup, camera panning, markers, and InfoWindow. */
const InnerBranchMap = ({
  selectedBranch,
  headOfficeBranch,
  allBranchesById,
  onSelectBranchById,
  language,
}) => {
  const t = getTranslations(language);
  const bt = t.branchesPage;
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const apiStatus = useApiLoadingStatus();

  // Plain dictionary caches (avoids shadowing window.Map since @vis.gl/react-google-maps exports Map)
  const [locatedById, setLocatedById] = useState({});
  const locatedRef = useRef({});
  locatedRef.current = locatedById;

  const [lookupErrorById, setLookupErrorById] = useState({});
  const [locatingId, setLocatingId] = useState(null);
  const [retryCounter, setRetryCounter] = useState(0);
  const lastFetchedKeyRef = useRef(null);
  const inFlightLookupRef = useRef(null);

  const [activeMarker, setActiveMarker] = useState(null);
  const [infoOpen, setInfoOpen] = useState(false);

  const [routeOrigin, setRouteOrigin] = useState(null);
  const [routeDestinationId, setRouteDestinationId] = useState(null);
  const [routeSummary, setRouteSummary] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState('');

  const selectedBranchId = selectedBranch?.id || '';
  const selectedBranchRef = useRef(selectedBranch);
  selectedBranchRef.current = selectedBranch;
  const placesLanguage = language === 'am' ? 'am' : 'en';

  // Admin-pinned branch coordinates from directory (takes precedence over Place search)
  const pinnedMarkersById = useMemo(() => {
    const mapDict = {};
    for (const branch of Object.values(allBranchesById || {})) {
      if (
        branch?.id &&
        typeof branch.lat === 'number' &&
        Number.isFinite(branch.lat) &&
        typeof branch.lng === 'number' &&
        Number.isFinite(branch.lng)
      ) {
        mapDict[branch.id] = {
          placeId: branch.placeId || '',
          displayName: branch.name,
          formattedAddress: branch.formattedAddress || branch.location || '',
          lat: branch.lat,
          lng: branch.lng,
          attributions: [],
          adminPinned: true,
        };
      }
    }
    return mapDict;
  }, [allBranchesById]);

  const markersById = useMemo(
    () => ({ ...locatedById, ...pinnedMarkersById }),
    [locatedById, pinnedMarkersById]
  );

  // Pan map whenever selected branch coordinates become available
  const activeLocation = selectedBranchId ? markersById[selectedBranchId] : null;
  useEffect(() => {
    if (!map || !activeLocation) return;
    map.panTo({ lat: activeLocation.lat, lng: activeLocation.lng });
    const currentZoom = map.getZoom();
    if (!currentZoom || currentZoom < 14) {
      map.setZoom(15);
    }
    setInfoOpen(true);
  }, [map, selectedBranchId, activeLocation]);

  // Clear route overlay if switching to a different destination branch
  useEffect(() => {
    if (routeDestinationId && routeDestinationId !== selectedBranchId) {
      setRouteOrigin(null);
      setRouteDestinationId(null);
      setRouteSummary(null);
      setRouteError('');
      setRouteLoading(false);
    }
  }, [selectedBranchId, routeDestinationId]);

  // Resolve coordinates for the currently selected branch via Place.searchByText unless admin pinned
  useEffect(() => {
    if (!selectedBranchId) return;

    const targetBranch = selectedBranchRef.current;
    if (!targetBranch) return;

    const hasAdminPin =
      typeof targetBranch.lat === 'number' &&
      Number.isFinite(targetBranch.lat) &&
      typeof targetBranch.lng === 'number' &&
      Number.isFinite(targetBranch.lng);

    if (hasAdminPin || locatedRef.current[selectedBranchId]) {
      setLocatingId(null);
      setLookupErrorById((prev) => {
        if (!prev[selectedBranchId]) return prev;
        const next = { ...prev };
        delete next[selectedBranchId];
        return next;
      });
      return;
    }

    if (!placesLib) return;

    const requestKey = `${selectedBranchId}:${placesLanguage}:${retryCounter}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    const queries = buildSearchQueries(targetBranch);
    if (queries.length === 0) return;

    const resolveBranchPlace = async () => {
      for (const textQuery of queries) {
        const { places } = await placesLib.Place.searchByText({
          textQuery,
          fields: ['id', 'displayName', 'formattedAddress', 'location'],
          locationBias: DEFAULT_ETHIOPIA_CENTER,
          maxResultCount: 1,
          region: 'et',
          language: placesLanguage,
        });
        const first = places?.[0];
        if (first?.location) {
          const lat =
            typeof first.location.lat === 'function'
              ? first.location.lat()
              : Number(first.location.lat);
          const lng =
            typeof first.location.lng === 'function'
              ? first.location.lng()
              : Number(first.location.lng);
          return {
            placeId: first.id || '',
            displayName: first.displayName || targetBranch.name,
            formattedAddress: first.formattedAddress || targetBranch.location || '',
            lat,
            lng,
            attributions: Array.isArray(first.attributions) ? first.attributions : [],
          };
        }
      }
      return null;
    };

    let activePromise;
    if (inFlightLookupRef.current?.key === requestKey) {
      activePromise = inFlightLookupRef.current.promise;
    } else {
      activePromise = resolveBranchPlace();
      inFlightLookupRef.current = { key: requestKey, promise: activePromise };
    }

    setLocatingId(selectedBranchId);
    setLookupErrorById((prev) => {
      const next = { ...prev };
      delete next[selectedBranchId];
      return next;
    });

    activePromise
      .then((resolved) => {
        if (cancelled) return;
        if (inFlightLookupRef.current?.key === requestKey) {
          inFlightLookupRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        setLocatingId((curr) => (curr === selectedBranchId ? null : curr));

        if (!resolved) {
          setLookupErrorById((prev) => ({
            ...prev,
            [selectedBranchId]: bt.locateNotFound,
          }));
          return;
        }

        setLocatedById((prev) => ({ ...prev, [selectedBranchId]: resolved }));
      })
      .catch((err) => {
        if (cancelled) return;
        if (inFlightLookupRef.current?.key === requestKey) {
          inFlightLookupRef.current = null;
        }
        // Latch on failure so 429/403/400 never trigger infinite retry loops
        lastFetchedKeyRef.current = requestKey;
        setLocatingId((curr) => (curr === selectedBranchId ? null : curr));
        notifyQuotaIfNeeded(err);
        setLookupErrorById((prev) => ({
          ...prev,
          [selectedBranchId]: bt.locateError,
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [selectedBranchId, placesLib, placesLanguage, retryCounter, bt.locateError, bt.locateNotFound]);

  const handleMarkerClick = useCallback(
    (branchId, markerInstance) => {
      setActiveMarker(markerInstance);
      setInfoOpen(true);
      if (branchId !== selectedBranchId) {
        onSelectBranchById?.(branchId);
      }
    },
    [selectedBranchId, onSelectBranchById]
  );

  const handleSelectedMarkerReady = useCallback((_branchId, markerInstance) => {
    setActiveMarker(markerInstance);
  }, []);

  const handleShowRoute = useCallback(() => {
    if (!activeLocation || !selectedBranchId) return;
    setRouteError('');
    setRouteSummary(null);
    setRouteLoading(true);
    setRouteDestinationId(selectedBranchId);

    const headLoc = headOfficeBranch?.id ? markersById[headOfficeBranch.id] : null;
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setRouteOrigin({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            label: bt.routeFromMyLocation,
          });
        },
        () => {
          setRouteOrigin({
            lat: headLoc?.lat ?? DEFAULT_ETHIOPIA_CENTER.lat,
            lng: headLoc?.lng ?? DEFAULT_ETHIOPIA_CENTER.lng,
            label: bt.routeFromHeadOffice,
          });
        },
        { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 }
      );
    } else {
      setRouteOrigin({
        lat: headLoc?.lat ?? DEFAULT_ETHIOPIA_CENTER.lat,
        lng: headLoc?.lng ?? DEFAULT_ETHIOPIA_CENTER.lng,
        label: bt.routeFromHeadOffice,
      });
    }
  }, [activeLocation, selectedBranchId, headOfficeBranch?.id, markersById, bt.routeFromMyLocation, bt.routeFromHeadOffice]);

  const handleRouteResult = useCallback((details) => {
    setRouteLoading(false);
    setRouteSummary(details);
  }, []);

  const handleRouteError = useCallback((msg) => {
    setRouteLoading(false);
    setRouteError(msg);
  }, []);

  const clearRoute = useCallback(() => {
    setRouteOrigin(null);
    setRouteDestinationId(null);
    setRouteSummary(null);
    setRouteError('');
    setRouteLoading(false);
  }, []);

  const locatedEntries = useMemo(() => Object.entries(markersById), [markersById]);
  const currentError = selectedBranchId ? lookupErrorById[selectedBranchId] : '';
  const externalUrls = getGoogleMapsExternalUrls(selectedBranch, activeLocation);

  if (apiStatus === APILoadingStatus.AUTH_FAILURE || apiStatus === APILoadingStatus.FAILED) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
        <AlertCircle className="h-8 w-8 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {bt.mapsUnavailable}
        </p>
        {selectedBranch && (
          <a
            href={externalUrls.viewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-awash-800 px-4 text-xs font-semibold text-white transition hover:bg-awash-900 dark:bg-awash-600 dark:hover:bg-awash-500"
          >
            <span>{bt.openInGoogleMaps}</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-soft dark:border-slate-800 dark:bg-slate-900">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={DEFAULT_ETHIOPIA_CENTER}
        defaultZoom={12}
        gestureHandling="greedy"
        fullscreenControl={true}
        streetViewControl={false}
        mapTypeControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        {locatedEntries.map(([id, loc]) => {
          const item = allBranchesById[id];
          const isSelected = id === selectedBranchId;
          return (
            <BranchAdvancedMarker
              key={id}
              branchId={id}
              position={{ lat: loc.lat, lng: loc.lng }}
              title={item?.name || loc.displayName}
              selected={isSelected}
              zIndex={isSelected ? 1000 : 10}
              onMarkerClick={handleMarkerClick}
              onSelectedMarkerReady={handleSelectedMarkerReady}
            />
          );
        })}

        {infoOpen && activeMarker && selectedBranch && activeLocation && (
          <InfoWindow
            anchor={activeMarker}
            maxWidth={280}
            onCloseClick={() => setInfoOpen(false)}
          >
            <div className="space-y-2 p-1 text-left text-slate-900">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#004d99]">
                  {selectedBranch.id === 'head-office' ? bt.headOfficeLabel : selectedBranch.category}
                </p>
                <h3 className="text-sm font-semibold leading-snug text-slate-900">
                  {selectedBranch.name}
                </h3>
                <p className="mt-0.5 text-xs leading-snug text-slate-600">
                  {activeLocation.formattedAddress || selectedBranch.location}
                </p>
              </div>

              {selectedBranch.manager && (
                <div className="flex items-center gap-1.5 border-t border-slate-100 pt-1.5 text-xs text-slate-700">
                  <UserCheck className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                  <span className="truncate font-medium">{selectedBranch.manager}</span>
                </div>
              )}

              {selectedBranch.phones?.[0] && (
                <a
                  href={`tel:${selectedBranch.phones[0].replace(/[^+\d]/g, '')}`}
                  className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-[#004d99] hover:underline"
                >
                  <Phone className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{selectedBranch.phones[0]}</span>
                </a>
              )}

              <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
                <button
                  type="button"
                  onClick={handleShowRoute}
                  className="inline-flex items-center gap-1 rounded-md bg-[#004d99] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#003d7a]"
                >
                  <RouteIcon className="h-3 w-3" aria-hidden="true" />
                  <span>{bt.directions}</span>
                </button>
                <a
                  href={externalUrls.directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100"
                >
                  <span>{bt.openInGoogleMaps}</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>

              {activeLocation.attributions?.length > 0 && (
                <p className="text-[10px] text-slate-400">
                  {activeLocation.attributions
                    .map((attr) => attr.provider || attr.providerURI || '')
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </div>
          </InfoWindow>
        )}

        {routeOrigin && activeLocation && routeDestinationId === selectedBranchId && (
          <BranchRouteLayer
            origin={{ lat: routeOrigin.lat, lng: routeOrigin.lng }}
            destination={{ lat: activeLocation.lat, lng: activeLocation.lng }}
            onRouteResult={handleRouteResult}
            onRouteError={handleRouteError}
          />
        )}
      </GoogleMap>

      {/* Compact Top Status / Selected Branch Overlay */}
      {selectedBranch && (
        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-lg border border-slate-200/90 bg-white/95 px-3 py-2 text-xs shadow-card backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
            {locatingId === selectedBranchId ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-awash-700 dark:text-awash-400" aria-hidden="true" />
            ) : (
              <MapPin className="h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-400" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                {selectedBranch.name}
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {locatingId === selectedBranchId
                  ? bt.locatingBranch
                  : activeLocation?.formattedAddress || selectedBranch.location}
              </p>
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            {activeLocation && (
              <button
                type="button"
                onClick={handleShowRoute}
                disabled={routeLoading}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-awash-800 px-3 text-xs font-semibold text-white shadow-card transition hover:bg-awash-900 disabled:opacity-60 dark:bg-awash-600 dark:hover:bg-awash-500"
              >
                <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{bt.directions}</span>
              </button>
            )}
            <a
              href={externalUrls.directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-3 text-xs font-medium text-slate-700 shadow-card backdrop-blur transition hover:border-awash-300 hover:text-awash-800 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:border-awash-600 dark:hover:text-awash-300"
            >
              <span className="hidden sm:inline">{bt.openInGoogleMaps}</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      )}

      {/* Route Summary / Lookup Error Footer */}
      {(currentError || routeSummary || routeError || routeLoading) && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex flex-wrap items-center justify-between gap-2">
          {currentError ? (
            <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/95 px-3 py-2 text-xs text-amber-900 shadow-card dark:border-amber-800 dark:bg-amber-950/95 dark:text-amber-200">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{currentError}</span>
              <button
                type="button"
                onClick={() => {
                  lastFetchedKeyRef.current = null;
                  setRetryCounter((c) => c + 1);
                }}
                className="inline-flex items-center gap-1 font-semibold underline hover:no-underline"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>{bt.retry}</span>
              </button>
            </div>
          ) : routeLoading ? (
            <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-xs text-slate-700 shadow-card dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-awash-700 dark:text-awash-400" aria-hidden="true" />
              <span>{routeOrigin?.label || bt.directions}...</span>
            </div>
          ) : routeError ? (
            <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-red-200 bg-red-50/95 px-3 py-2 text-xs text-red-800 shadow-card dark:border-red-900 dark:bg-red-950/95 dark:text-red-200">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{routeError}</span>
              <button type="button" onClick={clearRoute} aria-label={bt.clearRoute}>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : routeSummary ? (
            <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-awash-200 bg-white/95 px-3.5 py-2 text-xs text-slate-800 shadow-card dark:border-awash-800 dark:bg-slate-900/95 dark:text-slate-100">
              <RouteIcon className="h-3.5 w-3.5 shrink-0 text-awash-700 dark:text-awash-400" aria-hidden="true" />
              <span className="font-mono font-semibold tabular-nums">
                {(routeSummary.distanceMeters / 1000).toFixed(1)} km ·{' '}
                {Math.max(1, Math.round(routeSummary.durationMillis / 60000))} min
              </span>
              {routeOrigin?.label && (
                <span className="hidden text-slate-500 dark:text-slate-400 sm:inline">
                  ({routeOrigin.label})
                </span>
              )}
              <button
                type="button"
                onClick={clearRoute}
                className="ml-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                <span>{bt.clearRoute}</span>
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};

const BranchGoogleMap = ({
  selectedBranch,
  headOfficeBranch,
  allBranchesById,
  onSelectBranchById,
  language = 'en',
}) => {
  const t = getTranslations(language);
  const bt = t.branchesPage;
  const mapsLang = language === 'am' ? 'am' : 'en';

  if (!GOOGLE_MAPS_API_KEY) {
    const externalUrls = getGoogleMapsExternalUrls(selectedBranch, null);
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-slate-900">
        <MapPin className="h-8 w-8 text-awash-700 dark:text-awash-400" aria-hidden="true" />
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {selectedBranch?.name || bt.title}
        </p>
        <p className="max-w-sm text-xs text-slate-500 dark:text-slate-400">
          {bt.mapsUnavailable}
        </p>
        {selectedBranch && (
          <a
            href={externalUrls.viewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-awash-800 px-4 text-xs font-semibold text-white transition hover:bg-awash-900 dark:bg-awash-600 dark:hover:bg-awash-500"
          >
            <span>{bt.openInGoogleMaps}</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
    );
  }

  return (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      libraries={['marker', 'places', 'routes']}
      language={mapsLang}
      region="ET"
    >
      <InnerBranchMap
        selectedBranch={selectedBranch}
        headOfficeBranch={headOfficeBranch}
        allBranchesById={allBranchesById}
        onSelectBranchById={onSelectBranchById}
        language={language}
      />
    </APIProvider>
  );
};

export default BranchGoogleMap;
