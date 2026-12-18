(function () {
  "use strict";

  const PAGE_SIZE = 6;
  const BORROWING_API = "php/borrowing.php";

  let borrowingRecords = [];
  let registeredBorrowers = [];
  let equipmentInventory = [];
  let activeDetailsRecord = null;
  let currentUserRole = "";

  const state = {
    search: "",
    status: "All",
    page: 1
  };

  const navbar = document.querySelector(".navbar-wrapper");
  const rowsContainer = document.getElementById("rows");
  const emptyState = document.getElementById("empty");
  const countSummary = document.getElementById("count");
  const pageIndicator = document.getElementById("pageIndicator");
  const previousPageBtn = document.getElementById("previousPage");
  const nextPageBtn = document.getElementById("nextPage");
  const searchInput = document.getElementById("search");
  const filterTabs = Array.from(document.querySelectorAll(".tab"));

  const kpiActiveCount = document.getElementById("kpiActiveCount");
  const kpiDueTodayCount = document.getElementById("kpiDueTodayCount");
  const kpiOverdueCount = document.getElementById("kpiOverdueCount");

  const borrowingModal = document.getElementById("borrowingModal");
  const borrowingForm = document.getElementById("borrowingForm");
  const borrowingFormError = document.getElementById("borrowingFormError");
  const createBorrowingBtn = document.getElementById("createBorrowingBtn");
  const newBorrowingBtn = document.getElementById("newBorrowingBtn");
  const closeBorrowingModalBtn = document.getElementById("closeBorrowingModalBtn");
  const cancelBorrowingBtn = document.getElementById("cancelBorrowingBtn");

  const borrowerSelect = document.getElementById("borrower");
  const borrowerNameEl = document.getElementById("borrowerName");
  const borrowerContactEl = document.getElementById("borrowerContact");
  const borrowerAddressEl = document.getElementById("borrowerAddress");
  const borrowerStandingEl = document.getElementById("borrowerStanding");
  const borrowDateInput = document.getElementById("borrowDate");
  const returnDateInput = document.getElementById("returnDate");
  const equipmentListEl = document.getElementById("equipmentList");
  const addEquipmentBtn = document.getElementById("addEquipmentBtn");
  const totalItemsEl = document.getElementById("totalItems");
  const equipmentTypesEl = document.getElementById("equipmentTypes");
  const purposeInput = document.getElementById("purpose");
  const notesInput = document.getElementById("notes");

  const detailsModal = document.getElementById("detailsModal");
  const closeDetailsModalBtn = document.getElementById("closeDetailsModalBtn");
  const doneDetailsModalBtn = document.getElementById("doneDetailsModalBtn");
  const printDetailsBtn = document.getElementById("printDetailsBtn");
  const equipmentDetails = document.getElementById("equipmentDetails");
  const transactionEditor = document.getElementById("transactionEditor");
  const editDetailsBtn = document.getElementById("editDetailsBtn");
  const editDueDateInput = document.getElementById("editDueDate");
  const editNotesInput = document.getElementById("editNotes");
  const editStatusInput = document.getElementById("editStatus");
  const editStatusField = document.getElementById("editStatusField");
  const editFormError = document.getElementById("editFormError");
  const saveEditDetailsBtn = document.getElementById("saveEditDetailsBtn");
  const cancelEditDetailsBtn = document.getElementById("cancelEditDetailsBtn");

  const adminNav = document.getElementById("adminDropdownWrapper");
  const adminNavButton = document.getElementById("adminDropdownBtn");
  const restrictedOverlay = document.getElementById("restrictedOverlay");
  const closeRestrictedBtn = document.getElementById("closeRestricted");
  const mobileMenuButton = document.getElementById("mobileMenuBtn");
  const navLinks = document.getElementById("navLinks");
  const logoutBtn = document.getElementById("logoutBtn");
  const toastContainer = document.getElementById("toastContainer");

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(message, isError = false) {
    if (!toastContainer) {
      return;
    }

    const toast = document.createElement("div");
    toast.className = "toast";

    if (isError) {
      toast.style.borderLeft = "4px solid #dc2626";
    }

    toast.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <path d="m9 12 2 2 4-4"/>
      </svg>
      <span>${escapeHtml(message)}</span>
    `;

    toastContainer.appendChild(toast);

    setTimeout(function () {
      toast.style.opacity = "0";
      toast.style.transform = "translateY(8px)";
      toast.style.transition = "opacity 0.2s ease, transform 0.2s ease";
      setTimeout(function () {
        toast.remove();
      }, 220);
    }, 3200);
  }

  async function parseJsonResponse(response, label) {
    const rawText = await response.text();

    if (!rawText.trim()) {
      throw new Error(`${label} returned an empty response (HTTP ${response.status}).`);
    }

    try {
      return JSON.parse(rawText);
    } catch (error) {
      throw new Error(`${label} returned invalid JSON (HTTP ${response.status}).`);
    }
  }

  function syncModalOffset() {
    if (!navbar) {
      return;
    }

    document.documentElement.style.setProperty("--borrowing-navbar-height", `${navbar.offsetHeight}px`);
  }

  function lockPageScroll() {
    document.body.classList.add("modal-open");
  }

  function unlockPageScrollIfNoModalOpen() {
    if (!document.querySelector(".modal-backdrop.show, .details-backdrop.show")) {
      document.body.classList.remove("modal-open");
    }
  }

  function parseTimestamp(value) {
    if (!value) {
      return null;
    }

    const normalized = String(value).replace(" ", "T");
    const parsed = new Date(normalized);

    if (Number.isNaN(parsed.getTime())) {
      return null;
    }

    return parsed;
  }

  function formatShortDate(value) {
    const date = parseTimestamp(value);

    if (!date) {
      return "Not recorded";
    }

    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric"
    });
  }

  function formatLongDateTime(value) {
    const date = parseTimestamp(value);

    if (!date) {
      return "Not recorded";
    }

    const formattedDate = date.toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric"
    });
    const formattedTime = date.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });

    return `${formattedDate} • ${formattedTime}`;
  }

  function formatLocalDateTimeInput(date) {
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 16);
  }

  function formatTransactionCode(record) {
    const date = parseTimestamp(record.borrowDate);
    const year = date ? date.getFullYear() : new Date().getFullYear();
    const paddedId = String(record.borrowingId).padStart(4, "0");

    return `TRX-${year}-${paddedId}`;
  }

  function classifyBorrowingStatus(record) {
    const rawStatus = String(record.status || "").trim();
    const normalized = rawStatus.toLowerCase();

    if (normalized === "archived") {
      return {
        category: "Archived",
        label: "Archived",
        badgeClass: "archived",
        rowClass: "",
        detailStatusClass: "transaction-status-archived",
        detailStatusText: "● Archived",
        detailBadgeText: "● Archived",
        dueNote: "Transaction archived"
      };
    }

    if (record.returnDate || normalized === "returned") {
      return {
        category: "Returned",
        label: "Returned",
        badgeClass: "returned",
        rowClass: "",
        detailStatusClass: "transaction-status-returned",
        detailStatusText: "● Returned (Custody Completed)",
        detailBadgeText: "● Returned",
        dueNote: "Custody check-in completed"
      };
    }

    if (normalized === "cancelled" || normalized === "canceled") {
      return {
        category: "Cancelled",
        label: "Cancelled",
        badgeClass: "archived",
        rowClass: "",
        detailStatusClass: "transaction-status-archived",
        detailStatusText: "● Cancelled",
        detailBadgeText: "● Cancelled",
        dueNote: "Reservation cancelled"
      };
    }

    const dueDate = parseTimestamp(record.dueDate);
    const now = new Date();

    if (dueDate && dueDate.getTime() <= now.getTime()) {
      return {
        category: "Overdue",
        label: "Overdue",
        badgeClass: "overdue-status",
        rowClass: "row-overdue",
        detailStatusClass: "transaction-status-overdue",
        detailStatusText: "● Overdue (In Custody)",
        detailBadgeText: "● Overdue",
        dueNote: "Return date has passed"
      };
    }

    if (dueDate && dueDate.toDateString() === now.toDateString()) {
      return {
        category: "Due Today",
        label: "Due Today",
        badgeClass: "due-status",
        rowClass: "",
        detailStatusClass: "transaction-status-due",
        detailStatusText: "● Due Today (In Custody)",
        detailBadgeText: "● Due Today",
        dueNote: "Return due today"
      };
    }

    const activeLabel = rawStatus || "Reserved";

    return {
      category: "Active",
      label: activeLabel,
      badgeClass: "pending",
      rowClass: "",
      detailStatusClass: "transaction-status-active",
      detailStatusText: `● ${activeLabel} (In Custody)`,
      detailBadgeText: `● ${activeLabel}`,
      dueNote: computeDueCountdown(dueDate, now)
    };
  }

  function computeDueCountdown(dueDate, now) {
    if (!dueDate) {
      return "In custody";
    }

    const diffMs = dueDate.getTime() - now.getTime();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays <= 1) {
      return "Due tomorrow";
    }

    return `Due in ${diffDays} days`;
  }

  function normalizeRecord(raw) {
    const items = Array.isArray(raw.items) ? raw.items : [];
    const totalQuantity = items.reduce(function (sum, item) {
      return sum + (Number(item.quantity) || 0);
    }, 0);
    const equipmentSummary = items.length > 0
      ? items.map(function (item) {
        return item.equipmentname || "Unnamed Equipment";
      }).join(" & ")
      : "No equipment recorded";

    const record = {
      borrowingId: Number(raw.borrowingId),
      status: raw.status || "Reserved",
      purpose: raw.purpose || "",
      notes: raw.notes || "",
      reservationDate: raw.reservationDate || null,
      borrowDate: raw.borrowDate || null,
      dueDate: raw.dueDate || null,
      returnDate: raw.returnDate || null,
      borrowerId: Number(raw.borrowerId),
      borrowerCode: raw.borrowerCode || "",
      borrowerPurok: raw.borrowerPurok ? `Purok ${raw.borrowerPurok}` : "",
      borrowerName: raw.borrowerName || "Unknown Borrower",
      borrowerContact: raw.borrowerContact || "No contact recorded",
      borrowerStatus: raw.borrowerStatus || "",
      staffId: Number(raw.staffId),
      staffName: raw.staffName || "Staff",
      staffRole: raw.staffRole || "",
      items: items,
      totalQuantity: totalQuantity,
      equipmentSummary: equipmentSummary
    };

    record.ui = classifyBorrowingStatus(record);
    return record;
  }

  function getFilteredRecords() {
    return borrowingRecords.filter(function (record) {
      const cat = record.ui.category;
      const matchesFilter = state.status === "All"
        ? cat !== "Archived"
        : (state.status === "Active"
          ? (cat === "Active" || cat === "Due Today" || cat === "Overdue")
          : cat === state.status);

      if (!matchesFilter) {
        return false;
      }

      if (!state.search) {
        return true;
      }

      const haystack = [
        record.borrowerName,
        record.borrowerPurok,
        record.borrowerCode,
        record.equipmentSummary,
        record.purpose,
        formatTransactionCode(record),
        record.ui.label
      ].join(" ").toLowerCase();

      return haystack.includes(state.search);
    });
  }

  function renderSummaryCounts() {
    let activeTotal = 0;
    let dueTodayTotal = 0;
    let overdueTotal = 0;
    let returnedTotal = 0;
    let archivedTotal = 0;

    borrowingRecords.forEach(function (record) {
      const cat = record.ui.category;

      if (cat === "Returned") {
        returnedTotal += 1;
      } else if (cat === "Archived") {
        archivedTotal += 1;
      } else if (cat === "Cancelled") {
        return;
      } else {
        activeTotal += 1;

        if (cat === "Due Today") {
          dueTodayTotal += 1;
        } else if (cat === "Overdue") {
          overdueTotal += 1;
        }
      }
    });

    if (kpiActiveCount) {
      kpiActiveCount.textContent = String(activeTotal);
    }

    if (kpiDueTodayCount) {
      kpiDueTodayCount.textContent = String(dueTodayTotal);
    }

    if (kpiOverdueCount) {
      kpiOverdueCount.textContent = String(overdueTotal);
    }

    const tabCountMap = {
      All: borrowingRecords.filter(function (record) {
        return record.ui.category !== "Archived";
      }).length,
      Active: activeTotal,
      "Due Today": dueTodayTotal,
      Overdue: overdueTotal,
      Returned: returnedTotal,
      Archived: archivedTotal
    };

    filterTabs.forEach(function (tab) {
      const filterName = tab.dataset.filter;

      if (Object.prototype.hasOwnProperty.call(tabCountMap, filterName)) {
        tab.textContent = `${filterName} (${tabCountMap[filterName]})`;
      }
    });
  }

  function buildStatusBadgeHtml(ui) {
    if (ui.category === "Overdue") {
      return `<span class="status overdue-status"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" y1="7" x2="12" y2="13"/><circle cx="12" cy="17" r=".8"/></svg>Overdue</span>`;
    }

    if (ui.category === "Due Today") {
      return `<span class="status due-status">● Due<br>Today</span>`;
    }

    return `<span class="status ${escapeHtml(ui.badgeClass)}">● ${escapeHtml(ui.label)}</span>`;
  }

  function renderTable() {
    renderSummaryCounts();

    const filtered = getFilteredRecords();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    state.page = Math.min(state.page, totalPages);

    const startIndex = (state.page - 1) * PAGE_SIZE;
    const visibleRecords = filtered.slice(startIndex, startIndex + PAGE_SIZE);

    rowsContainer.innerHTML = visibleRecords.map(function (record) {
      const qtyClass = record.ui.category === "Overdue"
        ? "qty red"
        : record.ui.category === "Due Today"
          ? "qty orange"
          : "qty";
      const dateClass = record.ui.category === "Overdue"
        ? "date red"
        : record.ui.category === "Due Today"
          ? "date orange"
          : "date";
      const itemWord = record.totalQuantity === 1 ? "item" : "items";

      return `
        <tr class="${escapeHtml(record.ui.rowClass)}" data-status="${escapeHtml(record.ui.category)}">
          <td>${escapeHtml(record.borrowerName)}<span class="sub">${escapeHtml(record.borrowerPurok || record.borrowerCode || record.borrowerContact)}</span></td>
          <td class="equipment">${escapeHtml(record.equipmentSummary)}</td>
          <td class="${qtyClass}">${record.totalQuantity} ${itemWord}</td>
          <td class="date">${escapeHtml(formatShortDate(record.borrowDate))}</td>
          <td class="${dateClass}">${escapeHtml(formatShortDate(record.dueDate))}</td>
          <td>${buildStatusBadgeHtml(record.ui)}</td>
          <td>
            <div class="actions">
              <button class="view" type="button" data-view-id="${record.borrowingId}" aria-label="View details" title="View details">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>
              </button>
              ${canArchiveRecord(record) ? `
                <button class="archive-record" type="button" data-archive-id="${record.borrowingId}" aria-label="Archive transaction" title="Archive transaction">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18v4H3z"/><path d="M5 9v10h14V9M10 13h4"/></svg>
                </button>
              ` : ""}
            </div>
          </td>
        </tr>
      `;
    }).join("");

    if (emptyState) {
      emptyState.hidden = filtered.length !== 0;
      emptyState.textContent = borrowingRecords.length === 0
        ? "No borrowing records found in the database yet."
        : "No borrowing records match your search.";
    }

    const shownStart = filtered.length ? startIndex + 1 : 0;
    const shownEnd = Math.min(startIndex + PAGE_SIZE, filtered.length);

    if (countSummary) {
      countSummary.textContent = `Showing ${shownStart} to ${shownEnd} of ${filtered.length} borrowing records`;
    }

    if (pageIndicator) {
      pageIndicator.textContent = `Page ${state.page} of ${totalPages}`;
    }

    if (previousPageBtn) {
      previousPageBtn.disabled = state.page <= 1;
    }

    if (nextPageBtn) {
      nextPageBtn.disabled = state.page >= totalPages;
    }
  }

  function getEquipmentIcon(itemName) {
    if (/table|desk/i.test(itemName)) {
      return '<path d="M3 9h18M5 9v10m14-10v10M8 5h8l2 4H6l2-4Z"/>';
    }
    if (/chair/i.test(itemName)) {
      return '<path d="M4 13h16v6H4zM6 13V9a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4M7 19v2m10-2v2"/>';
    }
    if (/tent|canopy/i.test(itemName)) {
      return '<path d="m2 20 10-16 10 16H2Z M12 4v16"/>';
    }
    if (/sound|speaker/i.test(itemName)) {
      return '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="14" r="3"/><path d="M9 7h6"/>';
    }
    if (/microphone|mic/i.test(itemName)) {
      return '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2m7 9v3m-4 0h8"/>';
    }
    if (/megaphone/i.test(itemName)) {
      return '<path d="m3 11 18-5v12l-18-5zM7 13l2 8h4l-2-6m7-8v10"/>';
    }
    if (/first aid|medical/i.test(itemName)) {
      return '<rect x="3" y="6" width="18" height="15" rx="2"/><path d="M9 6V4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2m-3 4v7m-3.5-3.5h7"/>';
    }
    if (/grass cutter|lawn/i.test(itemName)) {
      return '<path d="m3 20 5-1 5-10 5 2m-10 8 10-1m-8-9 4-5m0 0 2 2m-2-2 5-1"/><circle cx="6" cy="20" r="1"/>';
    }
    if (/extension reel|cable/i.test(itemName)) {
      return '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 4v5m7-2-4 3m3 8-4-4m-8 4 3-4M5 7l4 3"/>';
    }

    return '<path d="m3 8 9-5 9 5-9 5-9-5Z"/><path d="M3 8v9l9 5 9-5V8M12 13v9"/>';
  }

  function renderIssuedEquipment() {
    if (!activeDetailsRecord) {
      return;
    }

    const items = activeDetailsRecord.items;
    const rowsTarget = document.getElementById("detailEquipmentRows");

    if (!items.length) {
      rowsTarget.innerHTML = '<tr><td colspan="5" style="text-align:center; color:#5e786a;">No equipment items recorded for this transaction.</td></tr>';
      return;
    }

    const isReturned = activeDetailsRecord.ui.category === "Returned";

    rowsTarget.innerHTML = items.map(function (item) {
      const qty = Number(item.quantity) || 0;
      const eqCode = `EQ-${String(item.equipment_id || 0).padStart(4, "0")}`;
      const conditionText = isReturned
        ? "Returned"
        : "Issued (In Custody)";

      return `
        <tr>
          <td>
            <div class="equipment-item-cell">
              <span class="equipment-item-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${getEquipmentIcon(item.equipmentname || "")}</svg></span>
              <div class="equipment-item-copy">
                <span class="equipment-name">${escapeHtml(item.equipmentname || "Unnamed Equipment")}</span>
                <span class="equipment-spec">Equipment ID #${escapeHtml(item.equipment_id)}</span>
              </div>
            </div>
          </td>
          <td>${escapeHtml(eqCode)}</td>
          <td>${escapeHtml(item.categoryname || "Uncategorized")}</td>
          <td><span class="quantity-pill">${qty} units</span></td>
          <td><span class="condition">${escapeHtml(conditionText)}</span></td>
        </tr>
      `;
    }).join("");
  }

  function openDetailsModal(borrowingId) {
    const record = borrowingRecords.find(function (item) {
      return item.borrowingId === Number(borrowingId);
    });

    if (!record) {
      return;
    }

    const statusClasses = [
      "transaction-status-active",
      "transaction-status-due",
      "transaction-status-overdue",
      "transaction-status-returned",
      "transaction-status-archived"
    ];

    const detailStatus = document.getElementById("detailStatus");
    const detailDueNote = document.getElementById("detailDueNote");
    const detailCustodyBadge = document.getElementById("detailCustodyBadge");

    [detailStatus, detailDueNote, detailCustodyBadge].forEach(function (element) {
      element.classList.remove(...statusClasses);
      element.classList.add(record.ui.detailStatusClass);
    });

    document.getElementById("detailLogSequence").textContent = `BORROWING #${String(record.borrowingId).padStart(4, "0")}`;
    document.getElementById("detailSlipId").textContent = formatTransactionCode(record);
    document.getElementById("detailCustodian").textContent = record.staffName;
    document.getElementById("detailBorrowerName").textContent = record.borrowerName;
    document.getElementById("detailContact").textContent = record.borrowerContact;
    document.getElementById("detailBorrowDate").textContent = formatLongDateTime(record.borrowDate);
    document.getElementById("detailReturnDate").textContent = formatLongDateTime(record.dueDate);
    document.getElementById("detailActualReturn").textContent = record.returnDate
      ? formatLongDateTime(record.returnDate)
      : "Pending Staff Check-In";
    document.getElementById("detailPurpose").textContent = record.purpose
      ? record.purpose
      : (record.notes || "No purpose specified.");
    document.getElementById("detailNotes").textContent = record.notes || "No notes recorded.";

    detailStatus.textContent = record.ui.detailStatusText;
    detailDueNote.textContent = record.ui.dueNote;
    detailCustodyBadge.textContent = record.ui.detailBadgeText;

    activeDetailsRecord = record;
    transactionEditor.hidden = true;
    editFormError.hidden = true;
    editDetailsBtn.hidden = !canEditRecord(record);
    equipmentDetails.open = false;
    document.getElementById("detailEquipmentTypes").textContent = String(record.items.length);
    document.getElementById("detailTotalReleased").textContent = String(record.totalQuantity);

    lockPageScroll();
    detailsModal.classList.add("show");
    detailsModal.setAttribute("aria-hidden", "false");
  }

  function closeDetailsModal() {
    detailsModal.classList.remove("show");
    detailsModal.setAttribute("aria-hidden", "true");
    unlockPageScrollIfNoModalOpen();
    activeDetailsRecord = null;
    equipmentDetails.open = false;
    document.getElementById("detailEquipmentRows").innerHTML = "";
    transactionEditor.hidden = true;
  }

  function canEditRecord(record) {
    const status = String(record.status || "").trim().toLowerCase();
    return !record.returnDate && (status === "reserved" || status === "borrowed");
  }

  function canArchiveRecord(record) {
    const status = String(record.status || "").trim().toLowerCase();
    return status !== "archived"
      && status !== "reserved"
      && (Boolean(record.returnDate) || status === "returned" || status === "cancelled" || status === "canceled");
  }

  function showEditFormError(message) {
    editFormError.textContent = message;
    editFormError.hidden = !message;
  }

  function openTransactionEditor() {
    if (!activeDetailsRecord || !canEditRecord(activeDetailsRecord)) {
      return;
    }

    const dueDate = parseTimestamp(activeDetailsRecord.dueDate);
    editDueDateInput.value = dueDate ? formatLocalDateTimeInput(dueDate) : "";
    editNotesInput.value = activeDetailsRecord.notes || "";
    editStatusInput.value = "";
    editStatusField.hidden = String(activeDetailsRecord.status || "").trim().toLowerCase() !== "reserved";
    showEditFormError("");
    transactionEditor.hidden = false;
    editDueDateInput.focus();
  }

  async function handleUpdateBorrowing() {
    if (!activeDetailsRecord) {
      return;
    }

    const dueDate = editDueDateInput.value;
    const dueDateValue = new Date(dueDate);
    const borrowDateValue = parseTimestamp(activeDetailsRecord.borrowDate);

    if (!dueDate || Number.isNaN(dueDateValue.getTime()) || !borrowDateValue || dueDateValue <= borrowDateValue) {
      showEditFormError("Expected return date must be later than the borrowing date.");
      return;
    }

    saveEditDetailsBtn.disabled = true;
    saveEditDetailsBtn.textContent = "Saving...";

    try {
      const response = await fetch(`${BORROWING_API}?action=update_borrowing`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          borrowing_id: activeDetailsRecord.borrowingId,
          duedate: dueDate,
          notes: editNotesInput.value.trim(),
          status: editStatusInput.value
        })
      });
      const result = await parseJsonResponse(response, "Borrowing update API");

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Failed to update borrowing transaction.");
      }

      closeDetailsModal();
      showToast(result.message || "Borrowing transaction updated successfully.");
      await loadBorrowingData();
    } catch (error) {
      console.error("Update borrowing error:", error);
      showEditFormError(error.message || "Failed to update borrowing transaction.");
    } finally {
      saveEditDetailsBtn.disabled = false;
      saveEditDetailsBtn.textContent = "Save Changes";
    }
  }

  async function archiveBorrowing(borrowingId, archiveButton) {
    const record = borrowingRecords.find(function (item) {
      return item.borrowingId === Number(borrowingId);
    });

    if (!record) {
      return;
    }

    if (record.ui.category === "Archived") {
      showToast("This borrowing transaction is already archived.", true);
      return;
    }

    if (!canArchiveRecord(record)) {
      showToast("This transaction cannot be archived yet. Update its status and confirm it has been returned.", true);
      return;
    }

    if (!window.confirm("Archive this borrowing transaction? It will remain available in the Archived tab.")) {
      return;
    }

    archiveButton.disabled = true;

    try {
      const response = await fetch(`${BORROWING_API}?action=archive`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          borrowing_id: record.borrowingId
        })
      });
      const result = await parseJsonResponse(response, "Borrowing archive API");

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Failed to archive borrowing transaction.");
      }

      showToast(result.message || "Borrowing transaction archived.");
      await loadBorrowingData();
    } catch (error) {
      console.error("Archive borrowing error:", error);
      showToast(error.message || "Failed to archive borrowing transaction.", true);
    } finally {
      archiveButton.disabled = false;
    }
  }

  function showFormError(message) {
    if (!borrowingFormError) {
      return;
    }

    if (!message) {
      borrowingFormError.hidden = true;
      borrowingFormError.textContent = "";
      return;
    }

    borrowingFormError.textContent = message;
    borrowingFormError.hidden = false;
  }

  function populateBorrowerSelect() {
    if (!borrowerSelect) {
      return;
    }

    if (!registeredBorrowers.length) {
      borrowerSelect.innerHTML = '<option value="">No registered borrowers found</option>';
      updateBorrowerPreview();
      return;
    }

    borrowerSelect.innerHTML = registeredBorrowers.map(function (borrower) {
      return `<option value="${borrower.borrowerId}">${escapeHtml(borrower.name)} (Purok ${borrower.purok} • ${escapeHtml(borrower.borrowerCode)})</option>`;
    }).join("");

    updateBorrowerPreview();
  }

  function updateBorrowerPreview() {
    const selectedId = Number(borrowerSelect.value);
    const borrower = registeredBorrowers.find(function (item) {
      return item.borrowerId === selectedId;
    });

    if (!borrower) {
      borrowerNameEl.textContent = "—";
      borrowerContactEl.textContent = "—";
      borrowerAddressEl.textContent = "—";
      borrowerStandingEl.innerHTML = "—";
      return;
    }

    borrowerNameEl.textContent = borrower.name;
    borrowerContactEl.textContent = borrower.contact || "Not recorded";
    borrowerAddressEl.textContent = `Purok ${borrower.purok}, ${borrower.streetAddress}`;

    const ongoingLabel = `${borrower.ongoingCount} ongoing`;
    const isWarning = borrower.standingStatus === "Restricted" || borrower.standingStatus === "Suspended";
    const badgeStyle = isWarning
      ? ' style="background:#fde8e8; color:#b91c1c;"'
      : "";

    borrowerStandingEl.innerHTML = `${escapeHtml(ongoingLabel)} &nbsp; <em${badgeStyle}>${escapeHtml(borrower.standingStatus)}</em>`;
  }

  function getAvailableEquipment() {
    return equipmentInventory.filter(function (item) {
      return item.status === "Available" && item.quantity > 0;
    });
  }

  function buildEquipmentOptionsHtml(selectedId) {
    const available = getAvailableEquipment();

    if (!available.length) {
      return '<option value="">No available equipment in stock</option>';
    }

    return available.map(function (item) {
      const selectedAttr = Number(selectedId) === item.equipmentId ? " selected" : "";
      return `<option value="${item.equipmentId}"${selectedAttr}>${escapeHtml(item.equipmentName)} (${item.quantity} available)</option>`;
    }).join("");
  }

  function syncEquipmentRow(entry) {
    const select = entry.querySelector(".equipment-select");
    const availabilityLabel = entry.querySelector(".equipment-availability");
    const qtyInput = entry.querySelector(".quantity-input");
    const selectedId = Number(select.value);
    const equipment = equipmentInventory.find(function (item) {
      return item.equipmentId === selectedId;
    });

    if (!equipment) {
      availabilityLabel.textContent = "Available: 0 pcs";
      qtyInput.max = "1";
      return;
    }

    availabilityLabel.textContent = `Available: ${equipment.quantity} pcs (${equipment.categoryName})`;
    qtyInput.max = String(Math.max(1, equipment.quantity));

    if (Number(qtyInput.value) > equipment.quantity) {
      qtyInput.value = String(Math.max(1, equipment.quantity));
    }
  }

  function createEquipmentRow(defaultEquipmentId) {
    const available = getAvailableEquipment();
    const chosenId = defaultEquipmentId || (available[0] ? available[0].equipmentId : "");

    const entry = document.createElement("div");
    entry.className = "equipment-entry";
    entry.innerHTML = `
      <div class="equipment-description" style="flex:1; min-width:0;">
        <select class="equipment-select" required>
          ${buildEquipmentOptionsHtml(chosenId)}
        </select>
        <span class="equipment-availability" style="margin-top:4px;">Available: 0 pcs</span>
      </div>
      <div class="equipment-quantity">
        <label>Qty:</label>
        <input class="quantity-input" type="number" min="1" value="1" required>
        <span>pcs</span>
        <button type="button" class="remove-equipment" aria-label="Remove equipment">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M9 6V3h6v3"/><line x1="10" y1="11" x2="10" y2="16"/><line x1="14" y1="11" x2="14" y2="16"/></svg>
        </button>
      </div>
    `;

    syncEquipmentRow(entry);
    return entry;
  }

  function resetEquipmentRows() {
    equipmentListEl.innerHTML = "";
    const available = getAvailableEquipment();
    const firstId = available[0] ? available[0].equipmentId : "";
    equipmentListEl.appendChild(createEquipmentRow(firstId));
    updateEquipmentTotal();
  }

  function updateEquipmentTotal() {
    const entries = Array.from(equipmentListEl.querySelectorAll(".equipment-entry"));
    const total = entries.reduce(function (sum, entry) {
      const qtyInput = entry.querySelector(".quantity-input");
      return sum + Math.max(0, Number(qtyInput ? qtyInput.value : 0) || 0);
    }, 0);

    totalItemsEl.textContent = `${total} pcs`;
    equipmentTypesEl.textContent = String(entries.length);
  }

  function updateDateTimeDisplay(input) {
    const display = input.parentElement.querySelector(".date-time-display");

    if (!display) {
      return;
    }

    if (!input.value) {
      display.textContent = "";
      return;
    }

    const dateTime = new Date(input.value);

    if (Number.isNaN(dateTime.getTime())) {
      display.textContent = "";
      return;
    }

    const formattedDate = new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric"
    }).format(dateTime);
    const formattedTime = new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    }).format(dateTime);

    display.textContent = `${formattedDate} - ${formattedTime}`;
  }

  function resetBorrowingFormDefaults() {
    showFormError("");
    populateBorrowerSelect();
    resetEquipmentRows();

    const now = new Date();
    const due = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    due.setHours(17, 0, 0, 0);

    borrowDateInput.value = formatLocalDateTimeInput(now);
    returnDateInput.value = formatLocalDateTimeInput(due);
    updateDateTimeDisplay(borrowDateInput);
    updateDateTimeDisplay(returnDateInput);

    purposeInput.value = "";
    notesInput.value = "";
  }

  function openBorrowingModal() {
    resetBorrowingFormDefaults();
    lockPageScroll();
    borrowingModal.classList.add("show");
    borrowingModal.setAttribute("aria-hidden", "false");
  }

  function closeBorrowingModal() {
    borrowingModal.classList.remove("show");
    borrowingModal.setAttribute("aria-hidden", "true");
    unlockPageScrollIfNoModalOpen();
  }

  async function loadLoggedInStaff() {
    const nameElement = document.getElementById("loggedInName");
    const roleElement = document.getElementById("loggedInRole");

    try {
      const response = await fetch("php/current_user.php", {
        method: "GET",
        credentials: "same-origin",
        headers: {
          Accept: "application/json"
        }
      });
      const result = await parseJsonResponse(response, "Current user API");

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Unable to load staff profile.");
      }

      const user = result.user;
      currentUserRole = String(user.role || "").trim().toLowerCase();
      document.body.dataset.role = currentUserRole;

      if (nameElement) {
        nameElement.textContent = user.name || "Unknown Staff";
      }

      if (roleElement) {
        roleElement.textContent = user.role || "Staff";
      }
    } catch (error) {
      console.error("Profile loading error:", error);
      currentUserRole = "";
      document.body.dataset.role = "";

      if (nameElement) {
        nameElement.textContent = "Not logged in";
      }

      if (roleElement) {
        roleElement.textContent = "Guest";
      }
    }
  }

  async function loadBorrowingData() {
    try {
      const response = await fetch(`${BORROWING_API}?action=get`, {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          Accept: "application/json"
        }
      });
      const result = await parseJsonResponse(response, "Borrowing API");

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Unable to load borrowing records.");
      }

      borrowingRecords = Array.isArray(result.borrowings)
        ? result.borrowings.map(normalizeRecord)
        : [];
      registeredBorrowers = Array.isArray(result.borrowers)
        ? result.borrowers
        : [];
      equipmentInventory = Array.isArray(result.equipment)
        ? result.equipment
        : [];

      renderTable();
    } catch (error) {
      console.error("Borrowing load error:", error);
      borrowingRecords = [];
      renderTable();

      if (emptyState) {
        emptyState.hidden = false;
        emptyState.textContent = error.message || "Unable to load borrowing records.";
      }

      showToast(error.message || "Unable to load borrowing records.", true);
    }
  }

  async function handleBorrowingSubmit(event) {
    event.preventDefault();
    showFormError("");

    if (!borrowingForm.reportValidity()) {
      return;
    }

    const borrowerId = Number(borrowerSelect.value);
    const borrowDateVal = borrowDateInput.value;
    const returnDateVal = returnDateInput.value;
    const purposeVal = purposeInput.value.trim();
    const notesVal = notesInput.value.trim();

    if (!borrowerId) {
      showFormError("Please select a registered borrower.");
      return;
    }

    const borrowDateObj = new Date(borrowDateVal);
    const returnDateObj = new Date(returnDateVal);

    if (returnDateObj <= borrowDateObj) {
      showFormError("Expected return date must be later than the borrowing date.");
      return;
    }

    if (!purposeVal) {
      showFormError("Please enter the purpose of the borrowing request.");
      purposeInput.focus();
      return;
    }

    const entries = Array.from(equipmentListEl.querySelectorAll(".equipment-entry"));

    if (!entries.length) {
      showFormError("Please add at least one equipment item.");
      return;
    }

    const items = [];

    for (const entry of entries) {
      const select = entry.querySelector(".equipment-select");
      const qtyInput = entry.querySelector(".quantity-input");
      const equipmentId = Number(select ? select.value : 0);
      const quantity = Number(qtyInput ? qtyInput.value : 0);

      if (!equipmentId || !Number.isInteger(quantity) || quantity < 1) {
        showFormError("Please select valid equipment and quantity greater than 0.");
        return;
      }

      items.push({
        equipment_id: equipmentId,
        quantity: quantity
      });
    }

    const labelSpan = createBorrowingBtn.querySelector("span");
    const originalLabel = labelSpan ? labelSpan.textContent : "Create Borrowing";
    createBorrowingBtn.disabled = true;

    if (labelSpan) {
      labelSpan.textContent = "Saving...";
    }

    try {
      const response = await fetch(`${BORROWING_API}?action=create`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          borrower_id: borrowerId,
          reservationdate: borrowDateVal,
          borrowdate: borrowDateVal,
          duedate: returnDateVal,
          purpose: purposeVal,
          notes: notesVal,
          items: items
        })
      });
      const result = await parseJsonResponse(response, "Borrowing create API");

      if (!response.ok || !result.success) {
        throw new Error(result.message || "Failed to create borrowing transaction.");
      }

      closeBorrowingModal();
      showToast(result.message || "Borrowing transaction created successfully.");
      await loadBorrowingData();
    } catch (error) {
      console.error("Create borrowing error:", error);
      showFormError(error.message || "Failed to create borrowing transaction.");
    } finally {
      createBorrowingBtn.disabled = false;

      if (labelSpan) {
        labelSpan.textContent = originalLabel;
      }
    }
  }

  function bindEvents() {
    syncModalOffset();
    window.addEventListener("resize", syncModalOffset);

    filterTabs.forEach(function (tab) {
      tab.addEventListener("click", function () {
        filterTabs.forEach(function (item) {
          const selected = item === tab;
          item.classList.toggle("active", selected);
          item.setAttribute("aria-selected", String(selected));
        });
        state.status = tab.dataset.filter || "All";
        state.page = 1;
        renderTable();
      });
    });

    if (searchInput) {
      searchInput.addEventListener("input", function () {
        state.search = searchInput.value.trim().toLowerCase();
        state.page = 1;
        renderTable();
      });
    }

    if (previousPageBtn) {
      previousPageBtn.addEventListener("click", function () {
        if (state.page > 1) {
          state.page -= 1;
          renderTable();
        }
      });
    }

    if (nextPageBtn) {
      nextPageBtn.addEventListener("click", function () {
        const totalPages = Math.ceil(getFilteredRecords().length / PAGE_SIZE);

        if (state.page < totalPages) {
          state.page += 1;
          renderTable();
        }
      });
    }

    rowsContainer.addEventListener("click", function (event) {
      const target = event.target.closest("[data-view-id], [data-archive-id]");

      if (!target) {
        return;
      }

      if (target.hasAttribute("data-view-id")) {
        openDetailsModal(target.dataset.viewId);
      } else {
        archiveBorrowing(target.dataset.archiveId, target);
      }
    });

    if (equipmentDetails) {
      equipmentDetails.addEventListener("toggle", function () {
        if (equipmentDetails.open) {
          renderIssuedEquipment();
        }
      });
    }

    if (newBorrowingBtn) {
      newBorrowingBtn.addEventListener("click", openBorrowingModal);
    }

    if (closeBorrowingModalBtn) {
      closeBorrowingModalBtn.addEventListener("click", closeBorrowingModal);
    }

    if (cancelBorrowingBtn) {
      cancelBorrowingBtn.addEventListener("click", closeBorrowingModal);
    }

    if (borrowingModal) {
      borrowingModal.addEventListener("click", function (event) {
        if (event.target === borrowingModal) {
          closeBorrowingModal();
        }
      });
    }

    if (closeDetailsModalBtn) {
      closeDetailsModalBtn.addEventListener("click", closeDetailsModal);
    }

    if (doneDetailsModalBtn) {
      doneDetailsModalBtn.addEventListener("click", closeDetailsModal);
    }

    if (printDetailsBtn) {
      printDetailsBtn.addEventListener("click", function () {
        equipmentDetails.open = true;
        renderIssuedEquipment();
        window.print();
      });
    }

    if (editDetailsBtn) {
      editDetailsBtn.addEventListener("click", openTransactionEditor);
    }

    if (saveEditDetailsBtn) {
      saveEditDetailsBtn.addEventListener("click", handleUpdateBorrowing);
    }

    if (cancelEditDetailsBtn) {
      cancelEditDetailsBtn.addEventListener("click", function () {
        transactionEditor.hidden = true;
        showEditFormError("");
      });
    }

    if (detailsModal) {
      detailsModal.addEventListener("click", function (event) {
        if (event.target === detailsModal) {
          closeDetailsModal();
        }
      });
    }

    if (borrowerSelect) {
      borrowerSelect.addEventListener("change", updateBorrowerPreview);
    }

    if (addEquipmentBtn) {
      addEquipmentBtn.addEventListener("click", function () {
        const available = getAvailableEquipment();

        if (!available.length) {
          showFormError("No available equipment in stock to add.");
          return;
        }

        const existingIds = new Set(
          Array.from(equipmentListEl.querySelectorAll(".equipment-select")).map(function (sel) {
            return Number(sel.value);
          })
        );
        const nextUnused = available.find(function (item) {
          return !existingIds.has(item.equipmentId);
        });
        const chosenId = nextUnused ? nextUnused.equipmentId : available[0].equipmentId;

        equipmentListEl.appendChild(createEquipmentRow(chosenId));
        updateEquipmentTotal();
      });
    }

    equipmentListEl.addEventListener("change", function (event) {
      if (event.target.classList.contains("equipment-select")) {
        const entry = event.target.closest(".equipment-entry");

        if (entry) {
          syncEquipmentRow(entry);
          updateEquipmentTotal();
        }
      }
    });

    equipmentListEl.addEventListener("input", updateEquipmentTotal);

    equipmentListEl.addEventListener("click", function (event) {
      const removeButton = event.target.closest(".remove-equipment");

      if (!removeButton) {
        return;
      }

      const entries = equipmentListEl.querySelectorAll(".equipment-entry");

      if (entries.length <= 1) {
        showFormError("At least one equipment item is required.");
        return;
      }

      removeButton.closest(".equipment-entry").remove();
      updateEquipmentTotal();
    });

    document.querySelectorAll(".date-time-control input[type='datetime-local']").forEach(function (input) {
      updateDateTimeDisplay(input);
      input.addEventListener("input", function () {
        updateDateTimeDisplay(input);
      });
      input.addEventListener("change", function () {
        updateDateTimeDisplay(input);
      });
      input.addEventListener("click", function (event) {
        if (typeof input.showPicker !== "function") {
          return;
        }

        event.preventDefault();
        input.showPicker();
      });
    });

    if (borrowingForm) {
      borrowingForm.addEventListener("submit", handleBorrowingSubmit);
    }

    if (adminNavButton) {
      adminNavButton.addEventListener("click", function (event) {
        event.stopPropagation();

        if (currentUserRole !== "admin") {
          adminNav.classList.remove("open");
          adminNavButton.setAttribute("aria-expanded", "false");
          restrictedOverlay.classList.remove("hidden");
          return;
        }

        const isOpen = adminNav.classList.toggle("open");
        adminNavButton.setAttribute("aria-expanded", String(isOpen));
      });
    }

    document.addEventListener("click", function (event) {
      if (adminNav && !adminNav.contains(event.target)) {
        adminNav.classList.remove("open");
        adminNavButton.setAttribute("aria-expanded", "false");
      }

      if (navLinks && !event.target.closest(".navbar")) {
        navLinks.classList.remove("mobile-open");
        mobileMenuButton.setAttribute("aria-expanded", "false");
      }
    });

    if (mobileMenuButton) {
      mobileMenuButton.addEventListener("click", function () {
        const isOpen = navLinks.classList.toggle("mobile-open");
        mobileMenuButton.setAttribute("aria-expanded", String(isOpen));
      });
    }

    if (navLinks) {
      navLinks.addEventListener("click", function (event) {
        if (event.target.closest("a")) {
          navLinks.classList.remove("mobile-open");
          mobileMenuButton.setAttribute("aria-expanded", "false");
        }
      });
    }

    if (closeRestrictedBtn) {
      closeRestrictedBtn.addEventListener("click", function () {
        restrictedOverlay.classList.add("hidden");
      });
    }

    if (restrictedOverlay) {
      restrictedOverlay.addEventListener("click", function (event) {
        if (event.target === restrictedOverlay) {
          restrictedOverlay.classList.add("hidden");
        }
      });
    }

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        closeBorrowingModal();
        closeDetailsModal();
        restrictedOverlay.classList.add("hidden");
        navLinks.classList.remove("mobile-open");
        mobileMenuButton.setAttribute("aria-expanded", "false");
      }
    });

    if (logoutBtn) {
      logoutBtn.addEventListener("click", function () {
        try {
          window.sessionStorage.removeItem("borrowhub_session");
          window.localStorage.removeItem("borrowhub_session");
        } catch (error) {
          console.error("Unable to clear BorrowHub session.", error);
        }

        window.location.href = "login.html";
      });
    }
  }

  bindEvents();
  loadLoggedInStaff();
  loadBorrowingData();
})();
