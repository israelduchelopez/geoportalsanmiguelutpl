// =========================================
// 1. CONFIGURACIÓN
// =========================================
const SUPABASE_URL = 'https://zhplkotqupymsoldyiye.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpocGxrb3RxdXB5bXNvbGR5aXllIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njg0NTgzNDIsImV4cCI6MjA4NDAzNDM0Mn0.VB81aAFSTgbPBw8u9aHg6OiOeAzbKV1z6gWY7mJIbdo';
const client = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let map, layers = {}, tempMarker = null, isPicking = false, finalCoords = null;

// CONFIGURACIÓN DE CAPAS
const configCapas = [
    { id: 'web_reportes', n: '⚠️ Reportes Ciudadanos', c: '#00e676', p: 'points', t: 'point', col: 'nombre' },
    { id: 'web_calles', n: 'Red Vial (Calles)', c: '#aaaaaa', p: 'top', t: 'line', w: 1.5, col: 'nombre' },
    { id: 'web_vias', n: 'Vía Estatal', c: '#ff5252', p: 'top', t: 'line', w: 3, col: null },
    { id: 'web_manzanas', n: 'Manzanas', c: '#9c27b0', p: 'mid', t: 'poly', o: 0.3, col: 'id' },
    { id: 'web_barrios', n: 'Barrios', c: '#ff9800', p: 'mid', t: 'poly', o: 0.2, col: 'nombre' },
    { id: 'web_area_urbana', n: 'Área Urbana', c: '#ffd600', p: 'mid', t: 'poly', o: 0.15, col: null },
    { id: 'web_expansion', n: 'Expansión Urbana', c: '#00bcd4', p: 'mid', t: 'poly', o: 0.15, col: null },
    { id: 'web_area_rural', n: 'Área Rural', c: '#4caf50', p: 'back', t: 'poly', o: 0.1, col: null },
    { id: 'web_parroquias', n: 'Límite Parroquial', c: '#607d8b', p: 'back', t: 'poly', o: 0.1, w: 2, d: '6,4', col: 'nombre' }
];

// =========================================
// 2. INICIALIZACIÓN
// =========================================
function init() {
    map = L.map('map', { zoomControl: false, attributionControl: false }).setView([-1.70, -79.04], 14);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.control.attribution({ position: 'bottomright', prefix: false }).addAttribution('&copy; OSM, &copy; CartoDB').addTo(map);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        maxZoom: 20, subdomains: 'abcd'
    }).addTo(map);
    
    map.createPane('back').style.zIndex = 350;
    map.createPane('mid').style.zIndex = 400;
    map.createPane('top').style.zIndex = 500;
    map.createPane('points').style.zIndex = 600;

    // EVENTO CLIC EN EL MAPA (FONDO)
    map.on('click', (e) => {
        if(isPicking) {
            fijarUbicacion(e.latlng.lat, e.latlng.lng, "Selección Manual");
            finalizarModoSeleccion(); // Salimos del modo picking pero mantenemos el punto
        }
    });

    // LISTENERS
    document.getElementById('btn-top-gps').addEventListener('click', usarGPS);
    document.getElementById('btn-top-pick').addEventListener('click', activarSeleccion);
    document.getElementById('btn-cancel').addEventListener('click', cancelarAccion);
    document.getElementById('btn-send').addEventListener('click', enviarReporte);

    renderCapas();
}

// =========================================
// 3. CAPAS (CON LA CORRECCIÓN DE CLIC)
// =========================================
function renderCapas() {
    const container = document.getElementById('layers-list');
    configCapas.forEach(c => {
        let symClass = c.t === 'point' ? 'legend-circle' : 'legend-symbol';
        let symStyle = c.t === 'line' ? `background:${c.c}; height:4px; margin-top:6px;` : `background:${c.c};`;
        
        const item = document.createElement('div');
        item.className = 'layer-item';
        item.innerHTML = `
            <input type="checkbox" id="chk_${c.id}">
            <div class="${symClass}" style="${symStyle}"></div>
            <label for="chk_${c.id}">${c.n}</label>
            <span id="spin_${c.id}" class="loading-spinner" style="display:none;">🔄</span>
        `;
        item.querySelector('input').addEventListener('change', () => toggleLayer(c.id));
        container.appendChild(item);
    });
}

async function toggleLayer(id) {
    const chk = document.getElementById(`chk_${id}`);
    const spin = document.getElementById(`spin_${id}`);
    const cfg = configCapas.find(x => x.id === id);

    if(!chk.checked) {
        if(layers[id]) { map.removeLayer(layers[id]); delete layers[id]; }
        return;
    }

    chk.disabled = true; spin.style.display = 'inline-block'; document.body.style.cursor = 'wait';

    try {
        let query = client.from(id).select(cfg.col ? `geojson, ${cfg.col}` : 'geojson');
        const { data, error } = await query;
        if(error) throw error;

        if(data && data.length > 0) {
            const l = L.geoJSON(null, {
                pane: cfg.p,
                style: { color: cfg.c, weight: cfg.w||1, fillOpacity: cfg.o||0.2, fillColor: cfg.c, dashArray: cfg.d||null },
                pointToLayer: function (feature, latlng) {
                    if(cfg.t === 'point') {
                        return L.marker(latlng, { icon: L.divIcon({ className: 'icono-reporte-custom', iconSize: [18, 18], iconAnchor: [9, 9] }) });
                    }
                },
                onEachFeature: (f, ly) => {
                    // 1. Configurar Popup normal (solo si tiene nombre)
                    if(cfg.col && f.properties[cfg.col]) {
                        ly.bindTooltip(f.properties[cfg.col].toString(), { direction: 'top' });
                        ly.bindPopup(`<b>${cfg.n}</b><br>${f.properties[cfg.col]}`);
                    }

                    // 2. CORRECCIÓN IMPORTANTE: INTERCEPTAR CLIC EN LA CAPA
                    ly.on('click', (e) => {
                        if(isPicking) {
                            // Si estamos seleccionando, ¡DETENER EL POPUP!
                            L.DomEvent.stopPropagation(e); 
                            L.DomEvent.preventDefault(e);
                            
                            // Usar la coordenada del clic para el reporte
                            fijarUbicacion(e.latlng.lat, e.latlng.lng, "Selección Manual");
                            
                            // Terminar modo selección (restaurar cursores)
                            finalizarModoSeleccion();
                        }
                    });
                }
            });
            
            data.forEach(d => {
                if(d.geojson) {
                    const g = (typeof d.geojson === 'string') ? JSON.parse(d.geojson) : d.geojson;
                    if(cfg.col) g.properties = { [cfg.col]: d[cfg.col] };
                    l.addData(g);
                }
            });
            layers[id] = l; map.addLayer(l);
        } else {
            // Capa vacía (silencioso o aviso sutil)
            chk.checked = false;
        }
    } catch (e) {
        console.error(e); chk.checked = false;
    } finally {
        chk.disabled = false; spin.style.display = 'none'; document.body.style.cursor = 'default';
    }
}

// =========================================
// 4. UBICACIÓN Y LÓGICA DE SELECCIÓN
// =========================================
function updateStatus(text, type) {
    const status = document.getElementById('location-status');
    status.innerHTML = text;
    status.className = 'status-box ' + type;
}

function usarGPS() {
    if(!navigator.geolocation) return alert("GPS inactivo.");
    const btn = document.getElementById('btn-top-gps');
    btn.innerHTML = '⏳...'; btn.disabled = true;
    updateStatus("Buscando señal GPS...", "status-waiting");

    navigator.geolocation.getCurrentPosition(
        (p) => { 
            fijarUbicacion(p.coords.latitude, p.coords.longitude, "GPS Detectado");
            btn.innerHTML = '📡 Usar mi GPS'; btn.disabled = false;
            // Si usamos GPS, mostramos botón cancelar por si quiere borrar el punto
            document.getElementById('btn-cancel').style.display = 'block';
        },
        (e) => { 
            alert("Error GPS"); btn.innerHTML = '📡 Usar mi GPS'; btn.disabled = false;
            updateStatus("Fallo de GPS", "status-neutral");
        }, 
        { enableHighAccuracy: true }
    );
}

function activarSeleccion() {
    isPicking = true;
    document.getElementById('map-container').classList.add('picking-mode-cursor');
    
    // Deshabilitar botones para evitar conflictos
    document.getElementById('btn-top-pick').disabled = true;
    document.getElementById('btn-top-pick').style.opacity = '0.5';
    
    // Mostrar botón cancelar
    document.getElementById('btn-cancel').style.display = 'block';
    
    // Mensaje claro
    updateStatus("👆 HAGA CLIC EN EL MAPA para marcar el punto", "status-waiting");
    
    // Cerrar cualquier popup abierto para evitar obstrucciones visuales
    map.closePopup();
}

// Función auxiliar para restaurar la interfaz (sin borrar el punto si fue exitoso)
function finalizarModoSeleccion() {
    isPicking = false;
    document.getElementById('map-container').classList.remove('picking-mode-cursor');
    document.getElementById('btn-top-pick').disabled = false;
    document.getElementById('btn-top-pick').style.opacity = '1';
}

// Esta función BORRA todo (cuando el usuario presiona Cancelar)
function cancelarAccion() {
    finalizarModoSeleccion();
    
    if(tempMarker) {
        map.removeLayer(tempMarker);
        tempMarker = null;
    }
    finalCoords = null;
    
    document.getElementById('btn-cancel').style.display = 'none';
    updateStatus("📍 Ubicación no definida", "status-neutral");
}

const redIcon = L.icon({ iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png', shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png', iconSize: [25, 41], iconAnchor: [12, 41], popupAnchor: [1, -34], shadowSize: [41, 41] });

function fijarUbicacion(lat, lng, source) {
    finalCoords = { lat, lng };
    if(tempMarker) map.removeLayer(tempMarker);
    tempMarker = L.marker([lat, lng], {icon: redIcon, draggable: true}).addTo(map);
    map.setView([lat, lng], 17);
    
    tempMarker.on('dragend', function(e) {
        const newPos = e.target.getLatLng();
        finalCoords = { lat: newPos.lat, lng: newPos.lng };
    });

    updateStatus(`<b>✅ Ubicación Lista</b><br><small>${lat.toFixed(5)}, ${lng.toFixed(5)}</small>`, "status-success");
    // Aseguramos que el botón cancelar esté visible para poder borrar el punto si se quiere
    document.getElementById('btn-cancel').style.display = 'block';
}

async function enviarReporte() {
    if(!finalCoords) return alert("❌ Primero debes definir una ubicación en el mapa.");
    const nom = document.getElementById('inpNombre').value;
    const tipo = document.getElementById('inpTipo').value;
    const desc = document.getElementById('inpDesc').value;

    if(!nom || !tipo || !desc) return alert("❌ Completa todos los campos.");

    const btn = document.getElementById('btn-send');
    const originalText = btn.innerText;
    btn.innerText = "ENVIANDO..."; btn.disabled = true;

    const { error } = await client.from('reportes_ciudadanos').insert({
        nombre: nom, tipo_requerimiento: tipo, comentarios: desc,
        latitud: finalCoords.lat, longitud: finalCoords.lng
    });

    if(error) {
        alert("Error: " + error.message);
    } else {
        alert("✅ Reporte enviado con éxito");
        document.getElementById('inpDesc').value = "";
        document.getElementById('inpNombre').value = "";
        document.getElementById('inpTipo').selectedIndex = 0;
        
        cancelarAccion(); // Borra el punto y resetea la UI
        
        // Recargar capa si está activa
        const chk = document.getElementById('chk_web_reportes');
        if(chk && chk.checked) { toggleLayer('web_reportes'); toggleLayer('web_reportes'); }
    }
    btn.innerText = originalText; btn.disabled = false;
}

init();