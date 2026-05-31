const addFrameButton = document.querySelector("#addFrameButton");
const framesContainer = document.querySelector("#framesContainer");
const calculatorInputs = document.querySelectorAll("[data-calculator-field]");
const calcStepCount = document.querySelector("#calcStepCount");
const calcEstimatedAmount = document.querySelector("#calcEstimatedAmount");
const calcEstimatedProfit = document.querySelector("#calcEstimatedProfit");

const DB_NAME = "rolling-bahis-db";
const DB_VERSION = 1;
const STORE_NAME = "appState";
const STATE_KEY = "rollingFrames";
const CALCULATOR_KEY = "rollingCalculator";

const currencyFormatter = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
});

let database;
let frames = [];
let calculatorState = {
  startAmount: "100",
  averageOdds: "1.50",
  targetAmount: "1000",
};

function createId() {
  if (crypto.randomUUID) {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function createBet(overrides = {}) {
  return {
    id: createId(),
    startingAmount: "",
    odds: 1.5,
    result: "pending",
    ...overrides,
  };
}

function createFrame() {
  return {
    id: createId(),
    title: `Rolling ${frames.length + 1}`,
    initialAmount: 100,
    createdAt: new Date().toISOString(),
    bets: [createBet()],
  };
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.addEventListener("upgradeneeded", () => {
      request.result.createObjectStore(STORE_NAME);
    });

    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  });
}

function loadFrames() {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(STATE_KEY);

    request.addEventListener("success", () => {
      resolve(Array.isArray(request.result) ? request.result : [createFrame()]);
    });

    request.addEventListener("error", () => reject(request.error));
  });
}

function loadCalculatorState() {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(CALCULATOR_KEY);

    request.addEventListener("success", () => {
      resolve({ ...calculatorState, ...(request.result ?? {}) });
    });

    request.addEventListener("error", () => reject(request.error));
  });
}

function saveFrames() {
  if (!database) {
    return;
  }

  const transaction = database.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  store.put(frames, STATE_KEY);
}

function saveCalculatorState() {
  if (!database) {
    return;
  }

  const transaction = database.transaction(STORE_NAME, "readwrite");
  const store = transaction.objectStore(STORE_NAME);
  store.put(calculatorState, CALCULATOR_KEY);
}

function parseAmount(value) {
  const amount = Number(String(value).replaceAll(",", "."));
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
}

function normalizeDecimalString(value) {
  const text = String(value).replaceAll(",", ".").replace(/[^\d.]/g, "");
  const firstDotIndex = text.indexOf(".");

  if (firstDotIndex === -1) {
    return text;
  }

  return `${text.slice(0, firstDotIndex + 1)}${text.slice(firstDotIndex + 1).replaceAll(".", "")}`;
}

function normalizeDecimalInput(input) {
  const selectionStart = input.selectionStart ?? input.value.length;
  const normalizedBeforeCursor = normalizeDecimalString(input.value.slice(0, selectionStart));
  const normalizedValue = normalizeDecimalString(input.value);

  input.value = normalizedValue;
  input.setSelectionRange(normalizedBeforeCursor.length, normalizedBeforeCursor.length);

  return normalizedValue;
}

function updateCalculatorInputs() {
  calculatorInputs.forEach((input) => {
    const field = input.dataset.calculatorField;

    if (!field) {
      return;
    }

    input.value = calculatorState[field] ?? "";
  });
}

function updateCalculatorResults() {
  const startAmount = parseAmount(calculatorState.startAmount);
  const averageOdds = parseAmount(calculatorState.averageOdds);
  const targetAmount = parseAmount(calculatorState.targetAmount);
  const hasValidValues = startAmount > 0 && averageOdds > 1 && targetAmount > 0;

  if (!hasValidValues) {
    calcStepCount.textContent = "--";
    calcEstimatedAmount.textContent = currencyFormatter.format(0);
    calcEstimatedProfit.textContent = currencyFormatter.format(0);
    return;
  }

  const requiredSteps =
    targetAmount <= startAmount
      ? 0
      : Math.ceil(Math.log(targetAmount / startAmount) / Math.log(averageOdds));
  const estimatedAmount = startAmount * averageOdds ** requiredSteps;
  const estimatedProfit = estimatedAmount - startAmount;

  calcStepCount.textContent = `${requiredSteps} adım`;
  calcEstimatedAmount.textContent = currencyFormatter.format(estimatedAmount);
  calcEstimatedProfit.textContent = currencyFormatter.format(estimatedProfit);
}

function calculateRows(frame) {
  let currentAmount = parseAmount(frame.initialAmount);

  return frame.bets.map((bet, index) => {
    const hasManualStartingAmount = String(bet.startingAmount ?? "").trim() !== "";
    const startingAmount = hasManualStartingAmount ? parseAmount(bet.startingAmount) : currentAmount;
    const odds = parseAmount(bet.odds);
    let nextAmount = startingAmount;

    if (bet.result === "win") {
      nextAmount = startingAmount * odds;
      currentAmount = nextAmount;
    }

    if (bet.result === "lose") {
      nextAmount = 0;
      currentAmount = 0;
    }

    return {
      ...bet,
      index: index + 1,
      odds,
      rawOdds: bet.odds,
      rawStartingAmount: hasManualStartingAmount ? bet.startingAmount : startingAmount,
      startingAmount,
      nextAmount,
    };
  });
}

function getSummary(frame, rows) {
  const initialAmount = parseAmount(frame.initialAmount);
  const lastRow = rows.at(-1);
  const finalAmount = lastRow ? lastRow.nextAmount : initialAmount;
  const profit = finalAmount - initialAmount;

  return {
    finalAmount,
    profit,
    activeSteps: rows.filter((row) => row.result === "win").length,
  };
}

function escapeAttribute(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function renderBetRows(frame, rows) {
  return rows
    .map(
      (row) => `
        <tr class="bet-row bet-row-${row.result}">
          <td data-label="#">${row.index}</td>
          <td data-label="Başlayan Para">
            <input
              aria-label="${row.index}. bahis başlayan para"
              data-frame-id="${frame.id}"
              data-bet-id="${row.id}"
              data-field="startingAmount"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              value="${escapeAttribute(row.rawStartingAmount || "")}"
            />
          </td>
          <td data-label="Oran">
            <input
              aria-label="${row.index}. bahis oranı"
              data-frame-id="${frame.id}"
              data-bet-id="${row.id}"
              data-field="odds"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              value="${escapeAttribute(row.rawOdds || "")}"
            />
          </td>
          <td data-label="Sonuç">
            <select
              aria-label="${row.index}. bahis sonucu"
              data-frame-id="${frame.id}"
              data-bet-id="${row.id}"
              data-field="result"
            >
              <option value="win" ${row.result === "win" ? "selected" : ""}>Kazandı</option>
              <option value="lose" ${row.result === "lose" ? "selected" : ""}>Kaybetti</option>
              <option value="pending" ${row.result === "pending" ? "selected" : ""}>Bekliyor</option>
            </select>
          </td>
          <td data-label="Sonraki Miktar" class="amount ${row.nextAmount > 0 ? "positive" : "zero"}">
            ${currencyFormatter.format(row.nextAmount)}
          </td>
          <td data-label="İşlem">
            <button
              class="remove-button"
              type="button"
              data-action="delete-bet"
              data-frame-id="${frame.id}"
              data-bet-id="${row.id}"
            >
              Sil
            </button>
          </td>
        </tr>
      `,
    )
    .join("");
}

function renderFrame(frame) {
  const rows = calculateRows(frame);
  const summary = getSummary(frame, rows);
  const profitClass = summary.profit > 0 ? "positive" : summary.profit < 0 ? "zero" : "";

  return `
    <article class="frame-card" data-frame-id="${frame.id}">
      <div class="frame-top">
        <div class="frame-field">
          <label for="title-${frame.id}">Rolling Adı</label>
          <input
            id="title-${frame.id}"
            class="frame-title-input"
            data-frame-id="${frame.id}"
            data-field="title"
            type="text"
            value="${escapeAttribute(frame.title)}"
          />
        </div>

        <div class="frame-field">
          <label for="amount-${frame.id}">Başlangıç Parası</label>
          <input
            id="amount-${frame.id}"
            class="frame-amount-input"
            data-frame-id="${frame.id}"
            data-field="initialAmount"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            value="${escapeAttribute(frame.initialAmount)}"
          />
        </div>

        <div class="frame-actions">
          <button type="button" data-action="add-bet" data-frame-id="${frame.id}">
            Bahis Ekle
          </button>
          <button
            class="secondary"
            type="button"
            data-action="clean-frame"
            data-frame-id="${frame.id}"
          >
            Temizle
          </button>
          <button
            class="secondary"
            type="button"
            data-action="delete-frame"
            data-frame-id="${frame.id}"
          >
            Frame Sil
          </button>
        </div>
      </div>

      <section class="summary-grid" aria-label="${escapeAttribute(frame.title)} özeti">
        <article class="summary-card">
          <span>Son Kasa</span>
          <strong>${currencyFormatter.format(summary.finalAmount)}</strong>
        </article>
        <article class="summary-card">
          <span>Toplam Kar / Zarar</span>
          <strong class="${profitClass}">${currencyFormatter.format(summary.profit)}</strong>
        </article>
        <article class="summary-card">
          <span>Kazanan Adım</span>
          <strong>${summary.activeSteps}</strong>
        </article>
      </section>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Başlayan Para</th>
              <th>Oran</th>
              <th>Sonuç</th>
              <th>Sonraki Kazanılan Miktar</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${renderBetRows(frame, rows)}
          </tbody>
        </table>
      </div>
    </article>
  `;
}

function restoreFocus(focusTarget) {
  if (!focusTarget) {
    return;
  }

  const selector = Object.entries(focusTarget.dataset)
    .map(([key, value]) => `[data-${key.replace(/[A-Z]/g, (match) => `-${match.toLowerCase()}`)}="${value}"]`)
    .join("");
  const element = framesContainer.querySelector(selector);

  if (!(element instanceof HTMLInputElement)) {
    return;
  }

  element.focus();

  try {
    element.setSelectionRange(focusTarget.selectionStart, focusTarget.selectionEnd);
  } catch {
    // Number inputs do not support text selection in every browser.
  }
}

function render(focusTarget) {
  if (frames.length === 0) {
    framesContainer.innerHTML = `
      <div class="empty-state">
        Henüz rolling frame yok. Yeni Rolling Başlat butonuyla ilk kaydı açın.
      </div>
    `;
    return;
  }

  framesContainer.innerHTML = frames.map(renderFrame).join("");
  restoreFocus(focusTarget);
}

function updateFrame(frameId, field, value, focusTarget) {
  frames = frames.map((frame) => {
    if (frame.id !== frameId) {
      return frame;
    }

    return {
      ...frame,
      [field]: value,
    };
  });

  saveFrames();
  render(focusTarget);
}

function updateBet(frameId, betId, field, value, focusTarget) {
  frames = frames.map((frame) => {
    if (frame.id !== frameId) {
      return frame;
    }

    const changedBetIndex = frame.bets.findIndex((bet) => bet.id === betId);
    const shouldAddNextBet =
      field === "result" &&
      value === "win" &&
      changedBetIndex === frame.bets.length - 1;

    return {
      ...frame,
      bets: frame.bets.map((bet) => {
        if (bet.id !== betId) {
          return bet;
        }

        return {
          ...bet,
          [field]: value,
        };
      }).concat(shouldAddNextBet ? createBet() : []),
    };
  });

  saveFrames();
  render(focusTarget);
}

function isKeptBetResult(result) {
  const normalizedResult = String(result).trim().toLowerCase();
  return ["win", "pending", "kazandı", "kazandi", "bekliyor"].includes(normalizedResult);
}

addFrameButton.addEventListener("click", () => {
  frames = [...frames, createFrame()];
  saveFrames();
  render();
});

framesContainer.addEventListener("input", (event) => {
  const target = event.target;

  if (!(target instanceof HTMLInputElement)) {
    return;
  }

  const { frameId, betId, field } = target.dataset;

  if (!frameId || !field) {
    return;
  }

  const decimalFields = ["initialAmount", "odds", "startingAmount"];
  const value = decimalFields.includes(field) ? normalizeDecimalInput(target) : target.value;
  const focusTarget = {
    dataset: { ...target.dataset },
    selectionStart: target.selectionStart,
    selectionEnd: target.selectionEnd,
  };

  if (betId) {
    updateBet(frameId, betId, field, value, focusTarget);
    return;
  }

  updateFrame(frameId, field, value, focusTarget);
});

framesContainer.addEventListener("change", (event) => {
  const target = event.target;

  if (!(target instanceof HTMLSelectElement)) {
    return;
  }

  const { frameId, betId, field } = target.dataset;

  if (!frameId || !betId || !field) {
    return;
  }

  updateBet(frameId, betId, field, target.value);
});

framesContainer.addEventListener("click", (event) => {
  const target = event.target;

  if (!(target instanceof Element)) {
    return;
  }

  const button = target.closest("[data-action]");

  if (!button) {
    return;
  }

  const { action, frameId, betId } = button.dataset;

  if (action === "add-bet" && frameId) {
    frames = frames.map((frame) => {
      if (frame.id !== frameId) {
        return frame;
      }

      return {
        ...frame,
        bets: [...frame.bets, createBet()],
      };
    });
  }

  if (action === "delete-frame" && frameId) {
    frames = frames.filter((frame) => frame.id !== frameId);
  }

  if (action === "clean-frame" && frameId) {
    const frameElement = button.closest(".frame-card");
    const keptBetIds = new Set(
      Array.from(frameElement?.querySelectorAll("select[data-bet-id]") ?? [])
        .filter((select) => select instanceof HTMLSelectElement && isKeptBetResult(select.value))
        .map((select) => select.dataset.betId),
    );

    frames = frames.map((frame) => {
      if (frame.id !== frameId) {
        return frame;
      }

      return {
        ...frame,
        bets: frame.bets.filter((bet) =>
          frameElement ? keptBetIds.has(bet.id) : isKeptBetResult(bet.result),
        ),
      };
    });
  }

  if (action === "delete-bet" && frameId && betId) {
    frames = frames.map((frame) => {
      if (frame.id !== frameId) {
        return frame;
      }

      return {
        ...frame,
        bets: frame.bets.filter((bet) => bet.id !== betId),
      };
    });
  }

  saveFrames();
  render();
});

calculatorInputs.forEach((input) => {
  input.addEventListener("input", () => {
    const field = input.dataset.calculatorField;

    if (!field) {
      return;
    }

    calculatorState = {
      ...calculatorState,
      [field]: normalizeDecimalInput(input),
    };

    saveCalculatorState();
    updateCalculatorResults();
  });
});

async function init() {
  try {
    database = await openDatabase();
    frames = await loadFrames();
    calculatorState = await loadCalculatorState();
    saveFrames();
    saveCalculatorState();
    updateCalculatorInputs();
    updateCalculatorResults();
    render();
  } catch (error) {
    console.error("Veritabanı başlatılamadı:", error);
    frames = [createFrame()];
    updateCalculatorInputs();
    updateCalculatorResults();
    render();
  }
}

init();
