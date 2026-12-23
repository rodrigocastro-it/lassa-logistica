// Processa o rastreio pelo GPS de um período (montar o histórico).
// Uso: node src/scripts/rastreioProcessar.js 2026-09-01 2026-12-23
// Períodos longos são feitos mês a mês, pra não segurar tudo na memória.
const { executar, somarDias } = require('../services/rastreioService');
const { pool } = require('../db/pg');

async function main() {
    const [de, ate] = process.argv.slice(2);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(de || '') || !/^\d{4}-\d{2}-\d{2}$/.test(ate || '')) {
        console.error('Uso: node src/scripts/rastreioProcessar.js AAAA-MM-DD AAAA-MM-DD');
        process.exit(1);
    }
    let inicio = de;
    while (inicio <= ate) {
        let fim = somarDias(inicio, 30);
        if (fim > ate) fim = ate;
        await executar(inicio, fim);
        inicio = somarDias(fim, 1);
    }
    await pool.end();
    process.exit(0);
}

main().catch((err) => {
    console.error('Erro no rastreio:', err.message);
    process.exit(1);
});
