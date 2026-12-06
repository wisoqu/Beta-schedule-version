import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

/**
 * DOM-проверки бета-доски: рендер, перетаскивание урока, редактор урока
 * и отметка накладки как «не ошибка». Запускаются в jsdom — браузер не нужен.
 */
async function main() {
  const dom = new JSDOM("<!doctype html><html><body><div id=\"root\"></div></body></html>", {
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const define = (key: string, value: unknown) =>
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  define("window", window);
  define("document", window.document);
  define("navigator", window.navigator);
  define("localStorage", window.localStorage);
  define("HTMLElement", window.HTMLElement);
  define("Node", window.Node);
  define("Element", window.Element);
  define("Event", window.Event);
  define("getComputedStyle", window.getComputedStyle);
  define("requestAnimationFrame", (callback: FrameRequestCallback) =>
    window.setTimeout(() => callback(Date.now()), 0),
  );
  define("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
  define("IS_REACT_ACT_ENVIRONMENT", true);

  window.localStorage.clear();

  // Прямоугольники ячеек задаём вручную — иначе в jsdom все элементы нулевые.
  const rects = new WeakMap<Element, DOMRect>();
  const makeRect = (left: number, top: number): DOMRect =>
    ({
      x: left,
      y: top,
      left,
      top,
      right: left + 100,
      bottom: top + 80,
      width: 100,
      height: 80,
      toJSON: () => ({}),
    }) as DOMRect;
  window.HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return rects.get(this) ?? makeRect(-1000, -1000);
  };

  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { act } = await import("react");
  const { default: App } = await import("../src/App.tsx");
  const { UIProvider } = await import("../src/store/ui.tsx");
  const { ScheduleStoreProvider } = await import("../src/store/scheduleStore.tsx");

  let passed = 0;
  const step = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  };

  const container = document.getElementById("root");
  assert.ok(container);

  const root = createRoot(container);
  await act(async () => {
    root.render(
      React.createElement(
        UIProvider,
        null,
        React.createElement(ScheduleStoreProvider, null, React.createElement(App, null)),
      ),
    );
  });

  const text = () => document.body.textContent ?? "";

  function pointerEvent(type: string, props: Record<string, unknown>): Event {
    const event = new window.Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, props);
    return event;
  }

  await step("доска отрисована: видны классы и уроки", () => {
    assert.ok(text().includes("5А"), "нет заголовка класса 5А");
    assert.ok(text().includes("Математика"), "нет названия предмета");
    const cells = document.querySelectorAll("[data-board-cell]");
    assert.ok(cells.length > 20, `ожидалось много ячеек, получено ${cells.length}`);
  });

  await step("панель накладок показывает найденные конфликты", async () => {
    const toggle = document.querySelector('button[title="Накладки"]');
    assert.ok(toggle);
    await act(async () => { toggle.dispatchEvent(new window.MouseEvent("click", { bubbles: true })); });
    assert.ok(text().includes("Накладки"), "нет панели накладок");
    assert.ok(text().includes("Педагог в двух уроках одновременно"), "нет накладки по педагогу");
    assert.ok(text().includes("Кабинет занят дважды"), "нет накладки по кабинету");
  });

  await step("короткий клик по уроку открывает редактор", async () => {
    const card = document.querySelector(".lesson-card");
    assert.ok(card);
    await act(async () => {
      card.dispatchEvent(
        pointerEvent("pointerdown", { pointerId: 1, clientX: 10, clientY: 10, button: 0, pointerType: "mouse" }),
      );
      window.dispatchEvent(pointerEvent("pointerup", { pointerId: 1, clientX: 10, clientY: 10 }));
    });
    assert.ok(text().includes("Предмет"), "редактор урока не открылся");
    assert.ok(text().includes("Кабинет"), "в редакторе нет выбора кабинета");
    const close = document.querySelector('[aria-label="Закрыть"]');
    await act(async () => {
      close?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
  });

  await step("урок можно отменить на дату и восстановить", async () => {
    const openFirst = async () => {
      const card = document.querySelector(".lesson-card"); assert.ok(card);
      await act(async () => {
        card.dispatchEvent(pointerEvent("pointerdown", {pointerId: 5, clientX: 10, clientY: 10, button: 0, pointerType: "mouse"}));
        window.dispatchEvent(pointerEvent("pointerup", {pointerId: 5, clientX: 10, clientY: 10}));
      });
    };
    await openFirst();
    const cancel = Array.from(document.querySelectorAll("button")).find(b => b.textContent?.includes("Отменить урок на эту дату"));
    assert.ok(cancel);
    await act(async () => { cancel.dispatchEvent(new window.MouseEvent("click", {bubbles:true})); });
    assert.ok(text().includes("Отменено"));
    await openFirst();
    const restore = Array.from(document.querySelectorAll("button")).find(b => b.textContent?.includes("Восстановить урок"));
    assert.ok(restore);
    await act(async () => { restore.dispatchEvent(new window.MouseEvent("click", {bubbles:true})); });
    assert.ok(!text().includes("Отменено"));
  });

  await step("перетаскивание урока меняет его место на доске", async () => {
    const cells = Array.from(document.querySelectorAll("[data-board-cell]")) as HTMLElement[];
    const sourceCell = cells.find((cell) => cell.querySelector(".lesson-card"));
    assert.ok(sourceCell, "не найдено ячейка с уроком");
    const sourceClass = sourceCell.dataset.classId;
    const sourceSlot = sourceCell.dataset.slotId;

    const targetCell = cells.find(
      (cell) =>
        cell.dataset.classId === sourceClass &&
        cell.dataset.slotId !== sourceSlot &&
        !cell.querySelector(".lesson-card"),
    );
    assert.ok(targetCell, "не найдено свободная ячейка в той же колонке");
    const targetSlot = targetCell.dataset.slotId;

    rects.set(sourceCell, makeRect(500, 500));
    rects.set(targetCell, makeRect(0, 0));

    const card = sourceCell.querySelector(".lesson-card");
    assert.ok(card);

    await act(async () => {
      card.dispatchEvent(
        pointerEvent("pointerdown", { pointerId: 7, clientX: 20, clientY: 20, button: 0, pointerType: "mouse" }),
      );
      window.dispatchEvent(
        pointerEvent("pointermove", { pointerId: 7, clientX: 40, clientY: 40 }),
      );
      window.dispatchEvent(
        pointerEvent("pointerup", { pointerId: 7, clientX: 40, clientY: 40 }),
      );
    });

    const moved = Array.from(document.querySelectorAll("[data-board-cell]")).find(
      (cell) =>
        cell.dataset.classId === sourceClass &&
        cell.dataset.slotId === targetSlot &&
        cell.querySelector(".lesson-card"),
    );
    assert.ok(moved, "урок не переместился в целевую ячейку");
  });

  await step("перенос сохраняется в localStorage", async () => {
    const raw = window.localStorage.getItem("school-schedule-beta:v1");
    assert.ok(raw, "состояние не сохранено");
    const parsed = JSON.parse(raw) as { lessons: Array<{ classGroupId: string; slotId: string }> };
    assert.ok(parsed.lessons.length > 0);
  });

  await step("отметка «это не ошибка» убирает накладку из активных", async () => {
    const countAcknowledgeButtons = () =>
      Array.from(document.querySelectorAll("button")).filter((b) =>
        (b.textContent ?? "").includes("Это не ошибка"),
      ).length;
    const before = countAcknowledgeButtons();
    assert.ok(before > 0, "нет кнопки «Это не ошибка»");
    const button = Array.from(document.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("Это не ошибка"),
    );
    assert.ok(button);
    await act(async () => {
      button.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    assert.equal(countAcknowledgeButtons(), before - 1, "накладка осталась в активных");
    assert.ok(text().includes("Отмечено как «не ошибка»"), "нет раздела отмеченных");
    assert.ok(text().includes("Вернуть в накладки"), "нет кнопки возврата в накладки");
  });

  await step("отмена возвращает последнее изменение", async () => {
    const undo = Array.from(document.querySelectorAll("button")).find(
      (b) => b.getAttribute("title") === "Отменить",
    );
    assert.ok(undo);
    await act(async () => {
      undo.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    assert.ok(!text().includes("Вернуть в накладки"), "отметка не вернулась в накладки");
  });

  await step("можно создать урок сразу как совмещёнку для двух классов", async () => {
    const emptyCells = Array.from(document.querySelectorAll("[data-board-cell]")) as HTMLElement[];
    const freeCell = emptyCells.find(
      (cell) => !cell.querySelector(".lesson-card") && cell.querySelector("button"),
    );
    assert.ok(freeCell, "нет свободной ячейки");
    const addBtn = freeCell.querySelector("button");
    assert.ok(addBtn);
    await act(async () => {
      addBtn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    assert.ok(text().includes("Совмещённый урок со вторым классом"), "нет блока совмещёнки в новом уроке");
    const close = document.querySelector('[aria-label="Закрыть"]');
    await act(async () => {
      close?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
  });

  await step("три главных раздела (Шаблоны, Расписание, Редактирование) переключаются", async () => {
    const findNavBtn = (label: string) =>
      Array.from(document.querySelectorAll("nav button")).find((b) =>
        (b.textContent ?? "").includes(label),
      );
    const tplBtn = findNavBtn("Шаблоны");
    const editBtn = findNavBtn("Редактирование");
    const schedBtn = findNavBtn("Расписание");
    assert.ok(tplBtn && editBtn && schedBtn, "нет кнопок трёх центральных разделов");

    await act(async () => {
      tplBtn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    assert.ok(text().includes("Шаблоны дней недели и звонков"), "не открылся раздел Шаблоны");

    await act(async () => {
      editBtn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    assert.ok(text().includes("Образовательная организация"), "не открылся раздел Редактирование");

    await act(async () => {
      schedBtn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    assert.ok(document.querySelectorAll("[data-board-cell]").length > 20, "не вернулся раздел Расписание");
  });

  await step("Этап 1: выбор предмета чипом в редакторе подставляет учителя и основной кабинет", async () => {
    const emptyCells = Array.from(document.querySelectorAll("[data-board-cell]")) as HTMLElement[];
    const freeCell = emptyCells.find(
      (cell) => !cell.querySelector(".lesson-card") && cell.querySelector("button"),
    );
    assert.ok(freeCell);
    await act(async () => {
      freeCell.querySelector("button")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    // Кликаем по чипу предмета «Физика» (у него учитель по умолчанию Волков Д.Н., основной кабинет 404)
    const physChip = Array.from(document.querySelectorAll('[role="dialog"] button')).find(
      (b) => b.textContent?.trim() === "Физика",
    );
    assert.ok(physChip, "не найден чип предмета Физика");
    await act(async () => {
      physChip.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    const selects = Array.from(document.querySelectorAll('[role="dialog"] select')) as HTMLSelectElement[];
    const hasVolkov = selects.some((sel) =>
      Array.from(sel.selectedOptions).some((opt) => opt.textContent?.includes("Волков Д.Н.")),
    );
    const hasRoom404 = selects.some((sel) =>
      Array.from(sel.selectedOptions).some((opt) => opt.textContent?.includes("404")),
    );
    assert.ok(hasVolkov, "учитель по умолчанию не подставился кликом по чипу");
    assert.ok(hasRoom404, "основной кабинет учителя не подставился автоматически");
    const close = document.querySelector('[aria-label="Закрыть"]');
    await act(async () => {
      close?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
  });

  await step("Этап 1: генератор классов и показ числа удаляемых уроков работают в справочниках", async () => {
    const findNavBtn = (label: string) =>
      Array.from(document.querySelectorAll("nav button")).find((b) =>
        (b.textContent ?? "").includes(label),
      );
    await act(async () => {
      findNavBtn("Редактирование")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    const genToggle = Array.from(document.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("Генератор параллелей"),
    );
    assert.ok(genToggle, "нет кнопки Генератор параллелей");
    await act(async () => {
      genToggle.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    assert.ok(text().includes("Предпросмотр"), "нет предпросмотра списка классов");
    const delete5a = document.querySelector('[aria-label="Удалить: 5А"]');
    assert.ok(delete5a, "нет кнопки удаления класса 5А");
    await act(async () => {
      delete5a.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    assert.ok(text().includes("Пропадёт уроков в расписании:"), "не показано количество удаляемых уроков");
    await act(async () => {
      findNavBtn("Расписание")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
  });

  await step("Этап 2: вкладки дней показывают даты, а клавиши ←/→ и цифры переключают день", async () => {
    const dayTabs = Array.from(document.querySelectorAll('[role="tab"]')) as HTMLElement[];
    assert.equal(dayTabs.length, 5, "по умолчанию 5 вкладок дней (Пн–Пт)");
    assert.equal(dayTabs[0]?.getAttribute("aria-selected"), "true");

    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "3", bubbles: true }));
    });
    const afterKey3 = Array.from(document.querySelectorAll('[role="tab"]'));
    assert.equal(afterKey3[2]?.getAttribute("aria-selected"), "true", "клавиша '3' не открыла Среду");

    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    const afterLeft = Array.from(document.querySelectorAll('[role="tab"]'));
    assert.equal(afterLeft[1]?.getAttribute("aria-selected"), "true", "ArrowLeft не переключил на Вторник");

    // Возвращаемся на Понедельник
    await act(async () => {
      window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "1", bubbles: true }));
    });
  });

  await step("Этап 3: добавление 8-го урока только классу 10Б скрывает пустой хвост у остальных классов параллели", async () => {
    const addBtn10b = document.querySelector('[aria-label="Добавить урок у 10Б"]');
    assert.ok(addBtn10b, "нет кнопки '+ урок' у 10Б");
    await act(async () => {
      addBtn10b.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    // Теперь у 10Б 8 слотов, а у остальных классов 10-й параллели (10Ае/н, 10Агум, 10В, 10Г) — по 7:
    // должны появиться свернутые хвостовые ячейки только внутри блока 10-й параллели.
    const tailPlaceholders = document.querySelectorAll("[data-inactive-tail-cell]");
    assert.equal(tailPlaceholders.length, 4, "у остальных 4 классов 10-й параллели 8-й слот должен быть скрыт");
  });

  await step("Этап 4: мультивыбор дней, копирование шаблона и отсутствие назойливого тултипа", async () => {
    // На доске тултип «Настроить шаблон звонков этого дня» НЕ висит в DOM без задержки наведения
    assert.ok(!text().includes("Настроить шаблон звонков этого дня →"), "тултип не должен перекрывать доску");

    const findNavBtn = (label: string) =>
      Array.from(document.querySelectorAll("nav button")).find((b) =>
        (b.textContent ?? "").includes(label),
      );
    await act(async () => {
      findNavBtn("Шаблоны")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    // Создаём копию шаблона
    const dupBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("Создать копию"),
    );
    assert.ok(dupBtn, "нет кнопки Создать копию шаблона");
    await act(async () => {
      dupBtn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    assert.ok(text().includes("(копия)"), "копия шаблона не появилась в списке");

    // Отмечаем все дни и применяем копию шаблона
    const checkAllBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("Отметить все дни"),
    );
    assert.ok(checkAllBtn);
    await act(async () => {
      checkAllBtn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    const applyCheckedBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      (b.textContent ?? "").includes("к выбранным дням"),
    );
    assert.ok(applyCheckedBtn, "нет кнопки применения шаблона к выбранным дням");
    await act(async () => {
      applyCheckedBtn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });

    await act(async () => {
      findNavBtn("Расписание")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    assert.ok(text().includes("(копия)"), "назначенный шаблон отображается на плашке дня");
  });

  await step("Этап 5: диалог предпросмотра печати и PDF открывается, переключает разрезы и совпадает с макетом печати", async () => {
    const printBtn = Array.from(document.querySelectorAll("header button")).find((b) =>
      (b.textContent ?? "").includes("Печать"),
    );
    assert.ok(printBtn, "нет кнопки Печать в шапке");
    await act(async () => {
      printBtn.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
    const dialog = document.querySelector('[aria-label="Предпросмотр печати и экспорт в PDF"]');
    assert.ok(dialog, "не открылось окно предпросмотра печати A4");
    assert.ok(text().includes("Сохранить в PDF"), "нет кнопки Сохранить в PDF");
    assert.ok(text().includes("Лист 1 из"), "нет нумерации листов A4 в шапке предпросмотра");

    // Переключаем вид на «По учителям» и проверяем обновление листов как в предпросмотре, так и в .print-only
    const viewSelect = document.querySelector('[aria-label="Вид печатной таблицы"]') as HTMLSelectElement | null;
    assert.ok(viewSelect, "нет переключателя вида печатной таблицы");
    await act(async () => {
      viewSelect.value = "teachers";
      viewSelect.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
    assert.ok(dialog.textContent?.includes("По учителям"), "предпросмотр не переключился в режим По учителям");
    const hiddenPrintArea = document.querySelector(".print-only");
    assert.ok(hiddenPrintArea?.textContent?.includes("По учителям"), "печатный DOM не синхронизирован с предпросмотром 1-в-1");

    const closeBtn = document.querySelector('[aria-label="Закрыть предпросмотр печати"]');
    await act(async () => {
      closeBtn?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
    });
  });

  await act(async () => root.unmount());
  window.close();
  console.log(`\nВсего DOM-проверок пройдено: ${passed}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
