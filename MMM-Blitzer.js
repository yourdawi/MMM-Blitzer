/* MagicMirror Module: MMM-Blitzer
 * By Dawi
 * MIT Licensed.
 */

Module.register("MMM-Blitzer", {
    defaults: {
        latitude: 52.5200,
        longitude: 13.4050,
        radius: 10, // in km
        types: ["ts", 0, 1, 2, 3, 4, 5, 6],
        updateInterval: 10 * 60 * 1000,
    },

    start: function() {
        this.loaded = false;
        this.blitzer = [];
        this.getData();
        this.scheduleUpdate();
    },

    // The request runs in node_helper.js: the blitzer.de API sends no CORS
    // headers, so the browser cannot fetch it directly.
    getData: function() {
        this.sendSocketNotification("BLITZER_GET_DATA", {
            identifier: this.identifier,
            config: this.config
        });
    },

    socketNotificationReceived: function(notification, payload) {
        if (!payload || payload.identifier !== this.identifier) {
            return;
        }
        if (notification === "BLITZER_DATA") {
            this.blitzer = payload.blitzer;
            this.loaded = true;
            this.updateDom();
        } else if (notification === "BLITZER_ERROR") {
            // Keep showing the last known data; only log the error.
            Log.error(`MMM-Blitzer: ${payload.error}`);
        }
    },

    scheduleUpdate: function() {
        setInterval(() => {
            this.getData();
        }, this.config.updateInterval);
    },

    getDom: function() {
        const wrapper = document.createElement("div");
        if (!this.loaded) {
            wrapper.innerHTML = "Loading...";
            return wrapper;
        }

        const header = document.createElement("div");
        header.style.display = "flex";
        header.style.alignItems = "center";
        header.style.justifyContent = "flex-end";

        const alertText = document.createElement("div");
        alertText.innerHTML = "<h2>Blitzer!</h2>";
        header.appendChild(alertText);

        wrapper.appendChild(header);

        const list = document.createElement("ul");
        list.style.textAlign = "right";
        list.style.listStyleType = "none";
        if (this.blitzer.length === 0) {
            const listItem = document.createElement("li");
            listItem.textContent = "Keine Blitzer im Umkreis";
            list.appendChild(listItem);
        }
        this.blitzer.forEach(blitzer => {
            const listItem = document.createElement("li");
            listItem.textContent = `${blitzer.street}, ${blitzer.max_speed} km/h`;
            list.appendChild(listItem);
        });
        wrapper.appendChild(list);
        return wrapper;
    }
});
