// ==========================================================
// IoT Sentinel Pro — Sistema de Telemetria Industrial
// Desenvolvido com POO, LocalStorage, Chart.js e ES6+
// ==========================================================

"use strict";

// ----------------------------------------------------------
// CLASSE: Sensor (POO com constructor e métodos internos)
// ----------------------------------------------------------
class Sensor {
  #id;
  #name;
  #type;
  #value;
  #minLimit;
  #maxLimit;
  #timestamp;

  constructor(name, type, value, minLimit, maxLimit) {
    this.#id = `sensor_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.#name = name.trim().toUpperCase();
    this.#type = type.trim().toUpperCase();
    this.#value = parseFloat(value);
    this.#minLimit = parseFloat(minLimit);
    this.#maxLimit = parseFloat(maxLimit);
    this.#timestamp = new Date().toISOString();
  }

  get id()        { return this.#id; }
  get name()      { return this.#name; }
  get type()      { return this.#type; }
  get value()     { return this.#value; }
  get minLimit()  { return this.#minLimit; }
  get maxLimit()  { return this.#maxLimit; }
  get timestamp() { return this.#timestamp; }

  // Calcula a mediana operacional (ponto médio entre min e max)
  get #mediana() {
    return (this.#minLimit + this.#maxLimit) / 2;
  }

  // Range operacional total
  get #range() {
    return this.#maxLimit - this.#minLimit;
  }

  // Percentual do valor dentro do range (0 a 100%)
  get percentual() {
    if (this.#range === 0) return 50;
    const pct = ((this.#value - this.#minLimit) / this.#range) * 100;
    return Math.min(100, Math.max(0, pct));
  }

  // Status: NORMAL | LIMITADO | CRITICO
  // Critério: CRITICO se valor < 30% do range a partir do min
  //           ou valor > 65% do range a partir do min
  // LIMITADO: se valor < 30% da mediana operacional
  getStatus() {
    const pct = this.percentual;
    const abaixoDa30 = this.#value < (this.#minLimit + this.#range * 0.30);
    const acimaD65   = this.#value > (this.#minLimit + this.#range * 0.65);
    const limitado   = this.#value < this.#mediana * 0.30;

    if (abaixoDa30 || acimaD65) return "CRITICO";
    if (limitado) return "LIMITADO";
    return "NORMAL";
  }

  // Unidade de medida por tipo
  getUnidade() {
    const unidades = {
      TEMPERATURA: "°C",
      PRESSAO:     "Bar",
      UMIDADE:     "%",
      VIBRACAO:    "mm/s",
      CORRENTE:    "A",
      TENSAO:      "V",
    };
    return unidades[this.#type] || "";
  }

  // Serializa para objeto simples (para LocalStorage)
  toJSON() {
    return {
      id:        this.#id,
      name:      this.#name,
      type:      this.#type,
      value:     this.#value,
      minLimit:  this.#minLimit,
      maxLimit:  this.#maxLimit,
      timestamp: this.#timestamp,
    };
  }

  // Recria instância a partir de objeto JSON (LocalStorage)
  static fromJSON(obj) {
    const s = new Sensor(obj.name, obj.type, obj.value, obj.minLimit, obj.maxLimit);
    // Restaurar id e timestamp originais usando workaround de setter
    Object.defineProperty(s, '_id_override', { value: obj.id });
    Object.defineProperty(s, '_ts_override', { value: obj.timestamp });
    s._restoreFromJSON(obj);
    return s;
  }

  // Método interno para restaurar campos privados após desserialização
  _restoreFromJSON(obj) {
    this.#id        = obj.id;
    this.#timestamp = obj.timestamp;
  }
}

// ----------------------------------------------------------
// CLASSE: SensorManager — gerencia o ciclo de vida completo
// ----------------------------------------------------------
class SensorManager {
  #sensors = [];
  #storageKey = "iot_sentinel_pro_v2";

  constructor() {
    this.#loadFromStorage();
  }

  // Adiciona e persiste
  add(sensor) {
    this.#sensors.push(sensor);
    this.#saveToStorage();
  }

  // Remove por ID
  remove(id) {
    this.#sensors = this.#sensors.filter(s => s.id !== id);
    this.#saveToStorage();
  }

  // Retorna todos os sensores
  getAll() {
    return [...this.#sensors];
  }

  // Filtra por categoria usando .filter()
  getByType(type) {
    if (type === "TODOS") return this.getAll();
    return this.#sensors.filter(s => s.type === type);
  }

  // Conta por status usando .filter() e .reduce()
  getStatusCounts() {
    return this.#sensors.reduce((acc, sensor) => {
      const status = sensor.getStatus();
      acc[status] = (acc[status] || 0) + 1;
      return acc;
    }, { NORMAL: 0, LIMITADO: 0, CRITICO: 0 });
  }

  // Média por categoria usando .filter() e .reduce()
  getMediasByType() {
    const types = [...new Set(this.#sensors.map(s => s.type))];
    return types.map(type => {
      const grupo = this.#sensors.filter(s => s.type === type);
      const soma = grupo.reduce((acc, s) => acc + s.value, 0);
      const media = soma / grupo.length;
      return { type, media: parseFloat(media.toFixed(2)), count: grupo.length };
    });
  }

  // Conta críticos por categoria
  getCriticosByType() {
    return this.#sensors.reduce((acc, sensor) => {
      if (sensor.getStatus() === "CRITICO") {
        acc[sensor.type] = (acc[sensor.type] || 0) + 1;
      }
      return acc;
    }, {});
  }

  // Total
  get count() { return this.#sensors.length; }

  // Persistência — LocalStorage API
  #saveToStorage() {
    const data = this.#sensors.map(s => s.toJSON());
    localStorage.setItem(this.#storageKey, JSON.stringify(data));
  }

  #loadFromStorage() {
    const raw = localStorage.getItem(this.#storageKey);
    if (!raw) return;
    try {
      const data = JSON.parse(raw);
      this.#sensors = data.map(obj => Sensor.fromJSON(obj));
    } catch {
      localStorage.removeItem(this.#storageKey);
    }
  }

  clearAll() {
    this.#sensors = [];
    localStorage.removeItem(this.#storageKey);
  }
}

// ----------------------------------------------------------
// ESTADO GLOBAL DA APLICAÇÃO
// ----------------------------------------------------------
const manager = new SensorManager();
let currentFilter = "TODOS";
let chartInstance = null;

// ----------------------------------------------------------
// INICIALIZAÇÃO
// ----------------------------------------------------------
document.addEventListener("DOMContentLoaded", () => {
  setupForm();
  render();
  startClock();
});

// ----------------------------------------------------------
// FORMULÁRIO — validação e envio
// ----------------------------------------------------------
function setupForm() {
  const form = document.getElementById("sensor-form");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    handleAddSensor();
  });
}

function handleAddSensor() {
  const name     = document.getElementById("sensor-name").value;
  const type     = document.getElementById("sensor-type").value;
  const minStr   = document.getElementById("sensor-min").value;
  const maxStr   = document.getElementById("sensor-max").value;
  const valueStr = document.getElementById("sensor-value").value;

  clearErrors();

  let valid = true;

  if (!name.trim()) {
    showError("err-name", "Nome é obrigatório.");
    valid = false;
  }
  if (!type) {
    showError("err-type", "Selecione uma categoria.");
    valid = false;
  }
  if (minStr === "" || isNaN(parseFloat(minStr))) {
    showError("err-min", "Informe o limite mínimo.");
    valid = false;
  }
  if (maxStr === "" || isNaN(parseFloat(maxStr))) {
    showError("err-max", "Informe o limite máximo.");
    valid = false;
  }
  if (valueStr === "" || isNaN(parseFloat(valueStr))) {
    showError("err-value", "Informe o valor atual.");
    valid = false;
  }
  if (valid && parseFloat(maxStr) <= parseFloat(minStr)) {
    showError("err-max", "Máximo deve ser maior que mínimo.");
    valid = false;
  }

  if (!valid) return;

  const sensor = new Sensor(
    name.trim().toUpperCase(),
    type,
    parseFloat(valueStr),
    parseFloat(minStr),
    parseFloat(maxStr)
  );

  manager.add(sensor);
  document.getElementById("sensor-form").reset();
  hideStatusPreview();
  render();
}

function showError(id, msg) {
  const el = document.getElementById(id);
  if (el) el.textContent = msg;
}

function clearErrors() {
  ["err-name","err-type","err-min","err-max","err-value"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = "";
  });
}

// ----------------------------------------------------------
// PREVIEW DE STATUS ao digitar o valor (onkeyup)
// ----------------------------------------------------------
function previewStatus() {
  const minStr   = document.getElementById("sensor-min").value;
  const maxStr   = document.getElementById("sensor-max").value;
  const valueStr = document.getElementById("sensor-value").value;

  if (!minStr || !maxStr || !valueStr) { hideStatusPreview(); return; }
  const min = parseFloat(minStr), max = parseFloat(maxStr), val = parseFloat(valueStr);
  if (isNaN(min) || isNaN(max) || isNaN(val) || max <= min) { hideStatusPreview(); return; }

  const tmp = new Sensor("TMP", "UMIDADE", val, min, max);
  const status = tmp.getStatus();

  const preview = document.getElementById("status-preview");
  preview.className = "status-preview";

  if (status === "NORMAL") {
    preview.classList.add("preview-ok");
    preview.innerHTML = `<span>✔</span> Status previsto: NORMAL`;
  } else if (status === "LIMITADO") {
    preview.classList.add("preview-warn");
    preview.innerHTML = `<span>⚠</span> Status previsto: LIMITADO`;
  } else {
    preview.classList.add("preview-critical");
    preview.innerHTML = `<span>✖</span> Status previsto: CRÍTICO`;
  }
}

function hideStatusPreview() {
  const el = document.getElementById("status-preview");
  el.className = "status-preview hidden";
  el.textContent = "";
}

// ----------------------------------------------------------
// FILTRO
// ----------------------------------------------------------
function setFilter(type) {
  currentFilter = type;
  document.querySelectorAll(".filter-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.filter === type);
  });
  renderSensorGrid();
  updateContentTitle();
}

// ----------------------------------------------------------
// LIMPAR TUDO
// ----------------------------------------------------------
function clearAllSensors() {
  if (manager.count === 0) return;
  if (!confirm("Deseja remover todos os sensores cadastrados?")) return;
  manager.clearAll();
  render();
}

// ----------------------------------------------------------
// RENDERIZAÇÃO COMPLETA
// ----------------------------------------------------------
function render() {
  renderSensorGrid();
  renderHeaderStats();
  renderStatsSummary();
  renderChart();
  updateContentTitle();
}

// ----------------------------------------------------------
// GRID DE SENSORES — .filter() + .forEach()
// ----------------------------------------------------------
function renderSensorGrid() {
  const grid  = document.getElementById("sensor-grid");
  const empty = document.getElementById("empty-state");
  const sensores = manager.getByType(currentFilter);

  // Remove todos os cards antigos (preserva empty-state)
  const cards = grid.querySelectorAll(".sensor-card");
  cards.forEach(c => c.remove());

  if (sensores.length === 0) {
    empty.style.display = "flex";
    return;
  }

  empty.style.display = "none";

  sensores.forEach(sensor => {
    const card = buildSensorCard(sensor);
    grid.appendChild(card);
  });
}

// ----------------------------------------------------------
// CONSTRUÇÃO DO CARD — DOM manipulation
// ----------------------------------------------------------
function buildSensorCard(sensor) {
  const status = sensor.getStatus();
  const statusClass = status === "NORMAL" ? "status-ok"
                    : status === "LIMITADO" ? "status-warn"
                    : "status-critical";

  const statusLabel = status === "NORMAL" ? "Normal"
                    : status === "LIMITADO" ? "Limitado"
                    : "Crítico";

  const pct = sensor.percentual.toFixed(1);
  const unidade = sensor.getUnidade();
  const ts = new Date(sensor.timestamp).toLocaleTimeString("pt-BR", {
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  });

  const card = document.createElement("div");
  card.className = `sensor-card ${statusClass}`;
  card.dataset.id = sensor.id;

  card.innerHTML = `
    <div class="card-header">
      <span class="card-name">${sensor.name}</span>
      <span class="card-type-badge">${sensor.type}</span>
    </div>
    <div class="card-value">
      <div class="card-value-number">${sensor.value}</div>
      <div class="card-value-unit">${unidade} — ${pct}% do range</div>
    </div>
    <div class="card-progress">
      <div class="progress-track">
        <div class="progress-fill" style="width: ${pct}%"></div>
      </div>
      <div class="progress-labels">
        <span class="progress-label">${sensor.minLimit}</span>
        <span class="progress-label">${sensor.maxLimit}</span>
      </div>
    </div>
    <div class="card-limits">
      <div class="limit-item">
        <span class="limit-label">Mín. Operacional</span>
        <span class="limit-value">${sensor.minLimit} ${unidade}</span>
      </div>
      <div class="limit-item" style="text-align:right">
        <span class="limit-label">Máx. Operacional</span>
        <span class="limit-value">${sensor.maxLimit} ${unidade}</span>
      </div>
    </div>
    <div class="card-footer">
      <div class="status-badge">
        <span class="status-dot"></span>
        <span class="status-text">${statusLabel}</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <span class="card-timestamp">${ts}</span>
        <button class="btn-delete" onclick="removeSensor('${sensor.id}')">
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
            <path d="M1.5 1.5l8 8M9.5 1.5l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
          Remover
        </button>
      </div>
    </div>
  `;

  return card;
}

// ----------------------------------------------------------
// REMOVER SENSOR — onclick via DOM
// ----------------------------------------------------------
function removeSensor(id) {
  manager.remove(id);
  render();
}

// ----------------------------------------------------------
// HEADER STATS — .reduce() via getStatusCounts()
// ----------------------------------------------------------
function renderHeaderStats() {
  const counts = manager.getStatusCounts();
  document.getElementById("count-total").textContent    = manager.count;
  document.getElementById("count-ok").textContent       = counts.NORMAL   || 0;
  document.getElementById("count-warn").textContent     = counts.LIMITADO || 0;
  document.getElementById("count-critical").textContent = counts.CRITICO  || 0;
}

// ----------------------------------------------------------
// ESTATÍSTICAS DA SIDEBAR — .filter() + .reduce()
// ----------------------------------------------------------
function renderStatsSummary() {
  const container = document.getElementById("stats-summary");

  if (manager.count === 0) {
    container.innerHTML = `<p class="empty-stats">Nenhum sensor cadastrado.</p>`;
    return;
  }

  const medias = manager.getMediasByType();
  const critsByType = manager.getCriticosByType();
  const counts = manager.getStatusCounts();

  const totalMedia = manager.getAll().reduce((acc, s) => acc + s.value, 0) / manager.count;

  let html = `
    <div class="stat-row">
      <span class="stat-row-label">Total cadastrado</span>
      <span class="stat-row-value">${manager.count}</span>
    </div>
    <div class="stat-row">
      <span class="stat-row-label">Normais</span>
      <span class="stat-row-value ok">${counts.NORMAL}</span>
    </div>
    <div class="stat-row">
      <span class="stat-row-label">Limitados</span>
      <span class="stat-row-value warn">${counts.LIMITADO}</span>
    </div>
    <div class="stat-row">
      <span class="stat-row-label">Críticos</span>
      <span class="stat-row-value critical">${counts.CRITICO}</span>
    </div>
    <div class="stat-row">
      <span class="stat-row-label">Média geral</span>
      <span class="stat-row-value">${totalMedia.toFixed(2)}</span>
    </div>
  `;

  medias.forEach(({ type, media, count }) => {
    const crits = critsByType[type] || 0;
    html += `
      <div class="stat-row">
        <span class="stat-row-label">${type} (${count})</span>
        <span class="stat-row-value ${crits > 0 ? "critical" : "ok"}">
          ${media} ${crits > 0 ? `⚠ ${crits}` : ""}
        </span>
      </div>
    `;
  });

  container.innerHTML = html;
}

// ----------------------------------------------------------
// GRÁFICO CHART.JS — .filter() + .reduce() para médias
// ----------------------------------------------------------
function renderChart() {
  const canvas = document.getElementById("sensor-chart");
  const medias = manager.getMediasByType();

  if (chartInstance) {
    chartInstance.destroy();
    chartInstance = null;
  }

  if (medias.length === 0) return;

  const critsByType = manager.getCriticosByType();

  const labels = medias.map(m => m.type);
  const values = medias.map(m => m.media);
  const colors = medias.map(m => {
    if (critsByType[m.type] > 0) return "rgba(239,68,68,0.75)";
    return "rgba(0,212,255,0.7)";
  });
  const borderColors = medias.map(m => {
    if (critsByType[m.type] > 0) return "rgba(239,68,68,1)";
    return "rgba(0,212,255,1)";
  });

  chartInstance = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [{
        label: "Valor Médio por Categoria",
        data: values,
        backgroundColor: colors,
        borderColor: borderColors,
        borderWidth: 1.5,
        borderRadius: 6,
        borderSkipped: false,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: {
            color: "#7a94b8",
            font: { family: "'Inter', sans-serif", size: 11 },
            boxWidth: 12,
          }
        },
        tooltip: {
          backgroundColor: "#0f1525",
          borderColor: "#1e2d4a",
          borderWidth: 1,
          titleColor: "#e2eaf5",
          bodyColor: "#7a94b8",
          padding: 12,
          callbacks: {
            label: (ctx) => {
              const type = ctx.label;
              const crits = critsByType[type] || 0;
              const sufixo = crits > 0 ? ` ⚠ ${crits} crítico(s)` : " ✔ Normal";
              return ` Média: ${ctx.parsed.y}${sufixo}`;
            }
          }
        }
      },
      scales: {
        x: {
          ticks: { color: "#7a94b8", font: { size: 11, family: "'Inter', sans-serif" } },
          grid:  { color: "rgba(30,45,74,0.5)" },
        },
        y: {
          ticks: { color: "#7a94b8", font: { size: 11, family: "'JetBrains Mono', monospace" } },
          grid:  { color: "rgba(30,45,74,0.5)" },
        }
      }
    }
  });
}

// ----------------------------------------------------------
// TITLE DA ÁREA PRINCIPAL
// ----------------------------------------------------------
function updateContentTitle() {
  const title = document.getElementById("content-title");
  const label = currentFilter === "TODOS" ? "Todos os Sensores" : `Categoria: ${currentFilter}`;
  const count = manager.getByType(currentFilter).length;
  title.textContent = `${label} (${count})`;
}

// ----------------------------------------------------------
// RELÓGIO EM TEMPO REAL — setInterval
// ----------------------------------------------------------
function startClock() {
  const el = document.getElementById("header-time");
  const update = () => {
    el.textContent = new Date().toLocaleString("pt-BR", {
      day: "2-digit", month: "2-digit", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit"
    });
  };
  update();
  setInterval(update, 1000);
}

// ----------------------------------------------------------
// Expor funções globais necessárias para eventos inline
// ----------------------------------------------------------
window.removeSensor    = removeSensor;
window.setFilter       = setFilter;
window.clearAllSensors = clearAllSensors;
window.previewStatus   = previewStatus;
