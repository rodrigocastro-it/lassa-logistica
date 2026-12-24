import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

// Mapa genérico da torre (OpenStreetMap, gratuito). Recebe:
//  - caminhoes: [{ lat, lng, rotulo, cor, popup }]  -> marcador com a placa
//  - pontos:    [{ lat, lng, cor, popup, raio }]    -> clientes / paradas
//  - linhas:    [{ pontos: [[lat,lng]...], cor }]   -> trajeto do GPS
//  - base:      { lat, lng }                         -> Lassa
// Enquadra tudo na primeira carga de dados (e quando `chaveEnquadrar` muda);
// depois respeita o zoom que a pessoa escolheu.
export default function MapaTorre({ caminhoes = [], pontos = [], linhas = [], base, altura = '420px', chaveEnquadrar }) {
    const divRef = useRef(null);
    const mapRef = useRef(null);
    const camadaRef = useRef(null);
    const enquadradoRef = useRef(null);

    useEffect(() => {
        if (!divRef.current || mapRef.current) return;
        const mapa = L.map(divRef.current, { scrollWheelZoom: false }).setView([-3.7, -40.35], 8);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap contributors',
            maxZoom: 18
        }).addTo(mapa);
        mapa.on('click', () => mapa.scrollWheelZoom.enable());
        const div = divRef.current;
        const sair = () => mapa.scrollWheelZoom.disable();
        div.addEventListener('mouseleave', sair);
        camadaRef.current = L.layerGroup().addTo(mapa);
        mapRef.current = mapa;
        return () => {
            div.removeEventListener('mouseleave', sair);
            mapa.remove();
            mapRef.current = null;
        };
    }, []);

    useEffect(() => {
        const mapa = mapRef.current;
        const camada = camadaRef.current;
        if (!mapa || !camada) return;
        camada.clearLayers();
        const limites = [];

        for (const l of linhas) {
            if (!l.pontos?.length) continue;
            L.polyline(l.pontos, { color: l.cor || '#3C66AC', weight: 3, opacity: 0.8 }).addTo(camada);
            limites.push(...l.pontos);
        }
        for (const p of pontos) {
            if (p.lat == null || p.lng == null) continue;
            const m = L.circleMarker([p.lat, p.lng], {
                radius: p.raio || 6,
                color: '#ffffff',
                weight: 2,
                fillColor: p.cor || '#3C66AC',
                fillOpacity: 1
            }).addTo(camada);
            if (p.popup) m.bindPopup(p.popup);
            if (p.dica) m.bindTooltip(p.dica);
            limites.push([p.lat, p.lng]);
        }
        if (base) {
            L.marker([base.lat, base.lng], {
                icon: L.divIcon({
                    className: '',
                    iconSize: null,
                    html: '<div style="width:max-content;background:#243D5A;color:#fff;font:600 11px Satoshi,sans-serif;padding:3px 7px;border-radius:6px;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,.3)">Lassa</div>',
                    iconAnchor: [22, 12]
                })
            }).addTo(camada);
            limites.push([base.lat, base.lng]);
        }
        for (const c of caminhoes) {
            if (c.lat == null || c.lng == null) continue;
            const m = L.marker([c.lat, c.lng], {
                icon: L.divIcon({
                    className: '',
                    iconSize: null,
                    html: `<div style="width:max-content;display:flex;align-items:center;gap:4px;background:#fff;border:2px solid ${c.cor};border-radius:999px;padding:2px 8px 2px 4px;font:600 11px Satoshi,sans-serif;color:#243D5A;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.25)"><span style="width:10px;height:10px;border-radius:999px;background:${c.cor}"></span>${c.rotulo}</div>`,
                    iconAnchor: [10, 12]
                }),
                zIndexOffset: 1000
            }).addTo(camada);
            if (c.popup) m.bindPopup(c.popup);
            limites.push([c.lat, c.lng]);
        }

        const chave = chaveEnquadrar ?? 'unica';
        if (limites.length > 0 && enquadradoRef.current !== chave) {
            mapa.fitBounds(L.latLngBounds(limites), { padding: [30, 30], maxZoom: 14 });
            enquadradoRef.current = chave;
        }
    }, [caminhoes, pontos, linhas, base, chaveEnquadrar]);

    return <div ref={divRef} style={{ height: altura, width: '100%' }} className="rounded-xl overflow-hidden z-0" />;
}
