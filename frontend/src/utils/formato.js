// Formatação comum das telas da torre (horário de Fortaleza, sem fuso de
// verão).
const FUSO = 'America/Fortaleza';

export function hojeLocal() {
    return new Date().toLocaleDateString('en-CA', { timeZone: FUSO });
}

export function somarDias(dia, n) {
    const d = new Date(`${dia}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

export function hora(valor) {
    if (!valor) return '—';
    return new Date(valor).toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' });
}

export function diaMes(valor) {
    if (!valor) return '—';
    const s = String(valor);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s.slice(8, 10)}/${s.slice(5, 7)}`;
    return new Date(valor).toLocaleDateString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit' });
}

export function diaHora(valor) {
    if (!valor) return '—';
    return `${diaMes(valor)} ${hora(valor)}`;
}

export function minutos(m) {
    const n = Math.round(Number(m) || 0);
    if (n < 60) return `${n} min`;
    return `${Math.floor(n / 60)}h${String(n % 60).padStart(2, '0')}`;
}

export function numero(v, casas = 0) {
    if (v == null || v === '') return '—';
    return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

// "DD/MM/YYYY HH:mm:ss" (Point Track, hora local) -> Date
export function dataPointTrack(s) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(s || '');
    if (!m) return null;
    return new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6]}-03:00`);
}

export function placaBonita(p) {
    const s = (p || '').replace(/[^A-Z0-9]/gi, '').toUpperCase();
    return s.length === 7 ? `${s.slice(0, 3)}-${s.slice(3)}` : (p || '—');
}

export const mesmaPlaca = (a, b) =>
    !!a && !!b && a.replace(/[^A-Z0-9]/gi, '').toUpperCase() === b.replace(/[^A-Z0-9]/gi, '').toUpperCase();

// "PNU7892, ORZ4469" -> "PNU-7892, ORZ-4469"
export const listaPlacas = (texto) => (texto || '').split(',').map((p) => p.trim()).filter(Boolean).map(placaBonita).join(', ');

// "JOSE CARLOS DA SILVA" -> "José Silva"? Sem acento a gente não adivinha:
// fica "Jose Silva" (primeiro e último nome, com inicial maiúscula).
export function nomeCurto(nome) {
    const partes = (nome || '').trim().split(/\s+/).filter(Boolean);
    if (partes.length === 0) return '';
    const cap = (p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
    const sem = partes.filter((p, i) => i === 0 || !/^(da|de|do|das|dos|e)$/i.test(p));
    return (sem.length > 1 ? [sem[0], sem[sem.length - 1]] : sem).map(cap).join(' ');
}
