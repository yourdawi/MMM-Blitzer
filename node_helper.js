/* MagicMirror Module: MMM-Blitzer - node_helper
 * By Dawi
 * MIT Licensed.
 *
 * Fetches the radar traps server side: the blitzer.de endpoint sends no CORS
 * headers, so the browser cannot request it directly.
 */

const NodeHelper = require("node_helper");
const Log = require("logger");

// The old backend (cdn2.atudo.net) no longer accepts connections. The rebuilt
// blitzer.de map reads this endpoint with the same type/box/z query and the
// same {pois: [...]} answer.
const API_URL = "https://www.blitzer.de/karte/api/markers";
const REQUEST_TIMEOUT_MS = 15000;
const KM_PER_DEGREE_LAT = 111.32;

// Clusters (type >= 1000) are resolved by asking again for a smaller box
// around them. Capped so a busy area cannot cause a flood of requests.
const MAX_CLUSTER_DEPTH = 3;
const MAX_REQUESTS = 12;

module.exports = NodeHelper.create({
    start: function () {
        Log.log(`Starting node_helper for: ${this.name}`);
    },

    socketNotificationReceived: function (notification, payload) {
        if (notification !== "BLITZER_GET_DATA") {
            return;
        }
        this.getBlitzer(payload.config)
            .then((blitzer) => {
                this.sendSocketNotification("BLITZER_DATA", { identifier: payload.identifier, blitzer });
            })
            .catch((error) => {
                Log.error(`[${this.name}] Error fetching data: ${error.message}`);
                this.sendSocketNotification("BLITZER_ERROR", { identifier: payload.identifier, error: error.message });
            });
    },

    getBlitzer: async function (config) {
        const lat = Number(config.latitude);
        const lng = Number(config.longitude);
        const radius = Number(config.radius) > 0 ? Number(config.radius) : 10;
        const types = Array.isArray(config.types) ? config.types.join(",") : String(config.types);

        const state = { requests: 0, seen: new Set(), result: [] };
        await this.collectArea(lat, lng, radius, types, 0, state);

        return state.result
            .map((poi) => ({
                type: poi.type,
                street: poi.address && poi.address.street ? poi.address.street : "Unknown",
                city: poi.address && poi.address.city ? poi.address.city : "",
                max_speed: poi.vmax && Number(poi.vmax) > 0 ? poi.vmax : "Unknown",
                distance: this.distanceKm(lat, lng, poi.lat, poi.lng)
            }))
            .filter((blitzer) => blitzer.distance <= radius)
            .sort((a, b) => a.distance - b.distance);
    },

    collectArea: async function (lat, lng, radiusKm, types, depth, state) {
        if (state.requests >= MAX_REQUESTS) {
            return;
        }
        state.requests++;
        const pois = await this.requestBox(this.boxAround(lat, lng, radiusKm), types);

        for (const poi of pois) {
            if (this.isCluster(poi)) {
                if (depth < MAX_CLUSTER_DEPTH) {
                    await this.collectArea(poi.lat, poi.lng, Math.max(radiusKm / 4, 0.5), types, depth + 1, state);
                }
                continue;
            }
            const key = poi.backend || poi.id || `${poi.lat},${poi.lng}`;
            if (!state.seen.has(key)) {
                state.seen.add(key);
                state.result.push(poi);
            }
        }
    },

    requestBox: async function (box, types) {
        const url = `${API_URL}?type=${types}&box=${box.join(",")}&z=18`;
        const response = await fetch(url, {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        });
        if (!response.ok) {
            throw new Error(`HTTP ${response.status} from ${API_URL}`);
        }
        const data = await response.json();
        // An empty area is answered with "pois": null.
        return Array.isArray(data.pois) ? data.pois : [];
    },

    // Box as south,west,north,east that is square on the ground.
    boxAround: function (lat, lng, radiusKm) {
        const dLat = radiusKm / KM_PER_DEGREE_LAT;
        const dLng = radiusKm / (KM_PER_DEGREE_LAT * Math.cos((lat * Math.PI) / 180));
        return [lat - dLat, lng - dLng, lat + dLat, lng + dLng].map((v) => v.toFixed(5));
    },

    isCluster: function (poi) {
        return poi.type === "cluster" || Number(poi.type) >= 1000;
    },

    distanceKm: function (lat1, lng1, lat2, lng2) {
        const toRad = (deg) => (deg * Math.PI) / 180;
        const dLat = toRad(lat2 - lat1);
        const dLng = toRad(lng2 - lng1);
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
        return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
});
