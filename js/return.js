(function () {
  'use strict';

  let records = [];

  const state = { page: 1, pageSize: 6, search: '', status: 'All' };
  const tbody = document.getElementById('returnsBody');
  const searchInput = document.getElementById('searchInput');
  const tabs = Array.from(document.querySelectorAll('.filter-tab'));
  const prevBtn = document.getElementById('prevPageBtn');
  const nextBtn = document.getElementById('nextPageBtn');
  const modalBackdrop = document.getElementById('returnModalBackdrop');
  const returnForm = document.getElementById('returnForm');
  let activeRecord = null;
  let modalMode = 'process';
  let processItems = [];
  let selectedProcessCondition = 'Good Condition';

  function syncModalOffset() {
    const navbar = document.querySelector('.navbar-wrapper');
    document.documentElement.style.setProperty('--return-navbar-height', navbar.offsetHeight + 'px');
  }

  function lockPageScroll() {
    document.body.classList.add('modal-open');
  }

  function unlockPageScroll() {
    document.body.classList.remove('modal-open');
  }

  syncModalOffset();
  window.addEventListener('resize', syncModalOffset);

  function getCounts() {
    return records.reduce(function (counts, record) {
      if (Object.prototype.hasOwnProperty.call(counts, record.status)) counts[record.status] += 1;
      return counts;
    }, { Pending: 0, 'Due Today': 0, Overdue: 0, Returned: 0 });
  }

  function renderCounts() {
    const counts = getCounts();
    document.getElementById('pendingCount').textContent = counts.Pending;
    document.getElementById('dueCount').textContent = counts['Due Today'];
    document.getElementById('overdueCount').textContent = counts.Overdue;
    document.getElementById('pendingTabCount').textContent = counts.Pending;
    document.getElementById('dueTabCount').textContent = counts['Due Today'];
    document.getElementById('overdueTabCount').textContent = counts.Overdue;
    document.getElementById('returnedTabCount').textContent = counts.Returned;
  }

  function getFilteredRecords() {
    const query = state.search;
    return records.filter(function (record) {
      const statusMatches = state.status === 'All' || record.status === state.status;
      const searchText = [record.name, record.memberCode, record.contact, record.email, record.address, record.purok, record.equipment, record.items, record.status].join(' ').toLowerCase();
      return statusMatches && searchText.includes(query);
    });
  }

  function statusClass(status) {
    return status.toLowerCase().replace(/\s+/g, '-');
  }

  function renderRows() {
    renderCounts();
    const filtered = getFilteredRecords();
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
    state.page = Math.min(state.page, totalPages);
    const start = (state.page - 1) * state.pageSize;
    const visible = filtered.slice(start, start + state.pageSize);
    tbody.innerHTML = visible.map(function (record) {
      const dueClass = record.status === 'Overdue' ? 'is-overdue' : record.status === 'Due Today' ? 'is-today' : '';
      const quantityUnavailable = !record.equipmentRows.length || record.equipmentRows.some(function (item) {
        return !Number.isInteger(item.quantity) || item.quantity < 1;
      });
      const actionLabel = record.status === 'Returned' ? 'Returned' : record.status === 'Overdue' ? 'View Details' : 'Process Return';
      const actionType = record.status === 'Returned' || record.status === 'Overdue' ? 'view' : 'process';
      const icon = actionType === 'view'
        ? '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'
        : '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>';
      return '<tr class="' + (record.status === 'Overdue' ? 'row-overdue' : '') + '">' +
        '<td><div class="borrower-name">' + escapeHTML(record.name) + '</div><span class="borrower-sub">' + escapeHTML(record.contact) + '</span></td>' +
        '<td><div class="equipment-name">' + escapeHTML(record.equipment) + '</div><span class="equipment-sub">' + escapeHTML(record.items) + '</span></td>' +
        '<td><div class="due-date ' + dueClass + '">' + escapeHTML(record.dueDate) + '<span class="due-time">' + escapeHTML(record.dueTime) + '</span></div></td>' +
        '<td><span class="status-badge ' + statusClass(record.status) + '">' + escapeHTML(record.status) + '</span></td>' +
        '<td class="action-cell"><div class="return-row-actions"><button type="button" class="action-btn ' + (record.status === 'Overdue' ? 'view' : record.status === 'Returned' ? 'returned-button' : '') + '" data-action="' + actionType + '" data-id="' + record.id + '"' + (actionType === 'process' && quantityUnavailable ? ' disabled title="Borrowed quantities are missing from the database record."' : '') + '>' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icon + '</svg>' + actionLabel + '</button>' +
        '<button type="button" class="delete-record-btn admin-only-action" data-delete-id="' + record.borrowingId + '" aria-label="Delete borrowing record" title="Delete record">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg></button></div></td>' +
        '</tr>';
    }).join('');

    const emptyState = document.getElementById('emptyState');
    emptyState.hidden = visible.length > 0;
    if (!visible.length) {
      emptyState.textContent = records.length
        ? 'No returns match your search or filter.'
        : 'No borrowing transactions are saved yet. This list populates after a borrowing is recorded.';
    }
    const shownStart = filtered.length ? start + 1 : 0;
    const shownEnd = Math.min(start + state.pageSize, filtered.length);
    document.getElementById('paginationSummary').textContent = 'Showing ' + shownStart + ' to ' + shownEnd + ' of ' + filtered.length + ' records';
    document.getElementById('pageIndicator').textContent = 'Page ' + state.page + ' of ' + totalPages;
    prevBtn.disabled = state.page <= 1;
    nextBtn.disabled = state.page >= totalPages;
  }

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    document.getElementById('toastContainer').appendChild(toast);
    window.setTimeout(function () {
      toast.remove();
    }, 2800);
  }

  async function parseJsonResponse(response, requestName) {
    const body = await response.text();
    if (!body.trim()) {
      throw new Error(requestName + ' returned an empty response (HTTP ' + response.status + '). Check the PHP/server logs.');
    }

    try {
      return JSON.parse(body);
    } catch (error) {
      throw new Error(requestName + ' returned invalid JSON (HTTP ' + response.status + '). Check the PHP/server logs.');
    }
  }

  function formatDate(value) {
    if (!value) return 'Not recorded';
    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    const date = match
      ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      : new Date(String(value).replace(' ', 'T'));
    return Number.isNaN(date.getTime())
      ? 'Not recorded'
      : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatTime(value) {
    if (!value) return '';
    const date = new Date(String(value).replace(' ', 'T'));
    return Number.isNaN(date.getTime())
      ? ''
      : date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  }

  function parseDateTime(value) {
    if (!value) return null;
    const dateOnly = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const date = dateOnly
      ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
      : new Date(String(value).replace(' ', 'T'));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function normalizeRecord(record) {
    const purok = record.purok || '';
    const phone = record.contactNumber || 'Not provided';
    const dueAt = parseDateTime(record.dueAt);
    const today = new Date();
    let status = record.status === 'Returned' ? 'Returned' : 'Pending';
    if (status !== 'Returned' && dueAt) {
      if (dueAt.getTime() <= today.getTime()) {
        status = 'Overdue';
      } else if (dueAt.toDateString() === today.toDateString()) {
        status = 'Due Today';
      }
    }
    return {
      id: Number(record.id),
      borrowingId: Number(record.borrowingId),
      borrowingReference: record.borrowingReference,
      memberCode: record.memberCode || '',
      name: record.name || 'Unknown borrower',
      contact: purok ? purok + ' • ' + phone : phone,
      contactNumber: phone,
      email: record.email || '',
      purok: purok,
      address: record.address || '',
      memberStatus: record.memberStatus || '',
      equipment: record.equipment || 'No equipment recorded',
      items: record.items || '',
      borrowedAt: record.borrowedAt,
      dueAt: record.dueAt,
      dueDate: formatDate(record.dueAt),
      dueTime: formatTime(record.dueAt),
      returnedAt: record.returnedAt,
      status: status,
      equipmentRows: Array.isArray(record.equipmentRows) ? record.equipmentRows : []
    };
  }

  async function loadRecords() {
    const response = await fetch('php/returns.php?action=get', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    });
    const data = await parseJsonResponse(response, 'Returns API');
    if (!response.ok || !data.success || !Array.isArray(data.records)) {
      throw new Error(data.message || 'Unable to load borrowing records.');
    }
    records = data.records.map(normalizeRecord);
    renderRows();
  }

  function getEquipmentRows(record) {
    return Array.isArray(record.equipmentRows) ? record.equipmentRows : [];
  }

  function getBorrowedAt(record) {
    return record.borrowedAt ? formatTurnover(record.borrowedAt) : 'Not recorded';
  }

  function getLocalDateTimeValue(date) {
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return localDate.toISOString().slice(0, 16);
  }

  function formatTurnover(value) {
    return new Date(value).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) +
      ' • ' + new Date(value).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  }

  function getReturnReference(record) {
    return record.returnReference || 'Not stored';
  }

  function getBorrowingReference(record) {
    return record.borrowingReference || 'Borrowing #' + record.id;
  }

  function formatQuantity(quantity, unit) {
    return quantity == null ? 'Not recorded' : quantity + ' ' + unit;
  }

  function renderProcessEquipment(record) {
    processItems = getEquipmentRows(record).map(function (item) {
      return {
        name: item.name,
        quantity: item.quantity,
        quantityReturned: item.quantity,
        unit: item.unit,
        inventoryId: item.inventoryId,
        restockBay: item.restockBay,
        condition: 'Good'
      };
    });
    document.getElementById('returningItemsCount').textContent = processItems.length + ' Returning Items';
    document.getElementById('processEquipmentRows').innerHTML = processItems.map(function (item, index) {
      const equipmentIcon = /table|desk/i.test(item.name)
        ? '<path d="M3 9h18M5 9v10m14-10v10M8 5h8l2 4H6l2-4Z"/>'
        : '<path d="M4 13h16v6H4zM6 13V9a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v4M7 19v2m10-2v2"/>';
      return '<tr>' +
        '<td><div class="process-equipment-cell"><span class="process-equipment-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + equipmentIcon + '</svg></span>' +
        '<span class="process-equipment-copy"><strong>' + escapeHTML(item.name) + '</strong><small><span class="inventory-tag">' + escapeHTML(item.inventoryId) + '</span><span> • Borrowed: ' + formatQuantity(item.quantity, escapeHTML(item.unit)) + '</span><span> • ' + escapeHTML(item.restockBay) + '</span></small></span></div></td>' +
        '<td class="returning-amount"><span>RETURNING</span><strong><output data-return-amount="' + index + '">' + item.quantity + '</output> of ' + item.quantity + ' units</strong></td>' +
        '<td><div class="quantity-stepper"><button type="button" data-qty-step="-1" data-item-index="' + index + '" aria-label="Return one fewer ' + escapeHTML(item.name) + '">−</button><output data-qty-value="' + index + '">' + item.quantity + '</output><button type="button" data-qty-step="1" data-item-index="' + index + '" aria-label="Return one more ' + escapeHTML(item.name) + '">+</button></div></td>' +
        '</tr>';
    }).join('');
    updateInspectionCounts();
  }

  function updateInspectionCounts() {
    const borrowedQuantity = processItems.reduce(function (sum, item) {
      return sum + item.quantity;
    }, 0);
    const returnedQuantity = processItems.reduce(function (sum, item) {
      return sum + item.quantityReturned;
    }, 0);
    const missingQuantity = Math.max(0, borrowedQuantity - returnedQuantity);
    const damagedQuantity = selectedProcessCondition === 'Damaged' ? returnedQuantity : 0;
    document.getElementById('damagedQuantity').textContent = damagedQuantity;
    document.getElementById('missingQuantity').textContent = missingQuantity;
    document.getElementById('processBorrowedTotal').innerHTML = borrowedQuantity + ' <small>pcs</small>';
    document.getElementById('processReturnedTotal').innerHTML = returnedQuantity + ' <small>pcs</small>';
    document.getElementById('processDamagedTotal').innerHTML = damagedQuantity + ' <small>pcs</small>';
    document.getElementById('processMissingTotal').innerHTML = missingQuantity + ' <small>pcs</small>';
    const needsReview = selectedProcessCondition !== 'Good Condition' || damagedQuantity > 0 || missingQuantity > 0;
    document.getElementById('clearanceStatus').classList.toggle('needs-review', needsReview);
    document.getElementById('clearanceStatus').innerHTML = needsReview
      ? '<span aria-hidden="true">!</span> Needs Review'
      : '<span aria-hidden="true">✓</span> Ready for Clearance';
    document.querySelectorAll('.condition-option').forEach(function (button) {
      const selected = button.dataset.condition === selectedProcessCondition;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    processItems.forEach(function (item, index) {
      const returningAmount = document.querySelector('[data-return-amount="' + index + '"]');
      const quantityValue = document.querySelector('[data-qty-value="' + index + '"]');
      if (returningAmount) returningAmount.textContent = item.quantityReturned;
      if (quantityValue) quantityValue.textContent = item.quantityReturned;
      const minusButton = document.querySelector('[data-item-index="' + index + '"][data-qty-step="-1"]');
      const plusButton = document.querySelector('[data-item-index="' + index + '"][data-qty-step="1"]');
      if (minusButton) minusButton.disabled = item.quantityReturned <= 0;
      if (plusButton) plusButton.disabled = item.quantityReturned >= item.quantity;
    });
  }

  function renderDetailsEquipment(items) {
    document.getElementById('detailsEquipmentRows').innerHTML = items.map(function (item) {
      const returnedQuantity = item.quantityReturned == null
        ? 'Not recorded'
        : formatQuantity(item.quantityReturned, escapeHTML(item.unit));
      const condition = item.condition || 'Not recorded';
      return '<tr>' +
        '<td class="return-equipment-name">' + escapeHTML(item.name) + '</td>' +
        '<td>' + formatQuantity(item.quantity, escapeHTML(item.unit)) + '</td>' +
        '<td>' + returnedQuantity + '</td>' +
        '<td><span class="condition-badge needs-attention"><span aria-hidden="true">!</span>' + escapeHTML(condition) + '</span></td>' +
        '</tr>';
    }).join('');
  }

  function openProcessView(record) {
    const now = new Date();
    document.getElementById('processBorrowerName').textContent = record.name;
    document.getElementById('processResidence').textContent = record.address || 'Address not recorded';
    document.getElementById('processContact').textContent = record.contactNumber;
    document.getElementById('processContactPurok').textContent = record.purok || 'Purok not recorded';
    document.getElementById('processMemberCode').textContent = record.memberCode || 'Member ID not recorded';
    document.getElementById('processEmail').textContent = record.email || 'Email not recorded';
    document.getElementById('processDeadline').textContent = record.dueDate;
    document.getElementById('processDueTime').textContent = record.dueTime.replace(/\s*\((Today|Overdue)\)/, '') + ' (Cut-off)';
    document.getElementById('turnoverTime').value = getLocalDateTimeValue(now);
    updateProcessTime(record);
    document.getElementById('returnNotes').value = '';
    document.getElementById('remarksCharacterCount').textContent = '0';
    selectedProcessCondition = 'Good Condition';
    document.getElementById('processEquipmentRows').innerHTML = '';
    renderProcessEquipment(record);
  }

  function updateProcessTime(record) {
    const turnoverValue = document.getElementById('turnoverTime').value;
    const dueAt = new Date(String(record.dueAt).replace(' ', 'T'));
    const status = new Date(turnoverValue) <= dueAt ? 'On-Time Check-In' : 'Late Check-In';
    document.getElementById('processTurnoverStatus').textContent = status;
    document.getElementById('processTurnoverStatus').classList.toggle('late', status === 'Late Check-In');
  }

  function openDetailsView(record) {
    const isReturned = record.status === 'Returned';
    const items = getEquipmentRows(record).map(function (item) {
      return {
        name: item.name,
        quantity: item.quantity,
        quantityReturned: isReturned ? null : 0,
        unit: item.unit,
        condition: isReturned ? 'Not recorded' : 'Awaiting inspection'
      };
    });
    const turnoverStatus = !isReturned
      ? 'Return pending'
      : !record.returnedAt
        ? 'Return date not recorded'
        : new Date(String(record.returnedAt).replace(' ', 'T')) <= new Date(String(record.dueAt).replace(' ', 'T'))
          ? 'Returned On Time'
          : 'Returned Late';

    const modalStatus = document.getElementById('modalStatus');
    modalStatus.hidden = false;
    modalStatus.classList.toggle('overdue-state', !isReturned);
    modalStatus.textContent = isReturned ? 'Returned' : record.status;
    document.getElementById('returnReference').textContent = getReturnReference(record);
    document.getElementById('borrowingReference').textContent = getBorrowingReference(record);
    document.getElementById('detailsBorrowerName').textContent = record.name;
    document.getElementById('detailsMemberCode').textContent = record.memberCode || 'Not recorded';
    document.getElementById('detailsContact').textContent = record.contactNumber || 'Not recorded';
    document.getElementById('detailsEmail').textContent = record.email || 'Not recorded';
    document.getElementById('detailsAddress').textContent = [record.address, record.purok].filter(Boolean).join(', ') || 'Not recorded';
    document.getElementById('detailsMemberStatus').textContent = record.memberStatus || 'Not recorded';
    document.getElementById('detailsBorrowedAt').textContent = getBorrowedAt(record);
    document.getElementById('detailsDeadline').textContent = record.dueDate + ' • ' + record.dueTime.replace(/\s*\((Today|Overdue)\)/, '');
    document.getElementById('detailsTurnoverAt').textContent = record.returnedAt ? formatTurnover(record.returnedAt) : 'Not recorded';
    document.getElementById('detailsTurnoverStatus').textContent = turnoverStatus;
    document.getElementById('detailsTurnoverStatus').classList.toggle('late', turnoverStatus === 'Returned Late');
    renderDetailsEquipment(items);
    document.getElementById('detailsOverallCondition').textContent = isReturned ? 'Not stored in database' : 'Pending inspection';
    document.getElementById('detailsDamagedQuantity').textContent = 'Not stored';
    document.getElementById('detailsMissingQuantity').textContent = 'Not stored';
    document.getElementById('detailsNotes').textContent = isReturned
      ? 'Inspection remarks are not stored in the current database schema.'
      : 'Physical inspection has not been completed.';
    document.getElementById('detailsStaffName').textContent = 'Not recorded';
    document.getElementById('detailsStaffRole').textContent = 'Not recorded';
    document.getElementById('detailsTimestamp').textContent = '';
    document.getElementById('detailsProcessBtn').hidden = isReturned;
    document.getElementById('printReturnReceiptBtn').hidden = !isReturned;
    document.getElementById('closeDetailsBtn').hidden = !isReturned;
    document.getElementById('cancelReturnBtn').hidden = isReturned;
  }

  function openModal(record, mode) {
    if (mode === 'process' && (!record.equipmentRows.length || record.equipmentRows.some(function (item) {
      return !Number.isInteger(item.quantity) || item.quantity < 1;
    }))) {
      showToast('Cannot process this return because borrowed item quantities are missing from the database record.');
      return;
    }

    if (modalBackdrop.hidden) lockPageScroll();
    activeRecord = record;
    modalMode = mode;
    modalBackdrop.hidden = false;
    document.getElementById('processView').hidden = mode !== 'process';
    document.getElementById('detailsView').hidden = mode !== 'details';
    document.getElementById('modalTitle').textContent = mode === 'process' ? 'Process Equipment' : 'Return Details';
    document.getElementById('modalStatus').hidden = mode === 'process';
    document.getElementById('processTransactionRef').hidden = mode !== 'process';
    document.getElementById('processTransactionRef').textContent = getBorrowingReference(record);
    document.getElementById('returnReferenceGroup').hidden = mode === 'process';
    document.getElementById('borrowingReferenceGroup').hidden = mode === 'process';
    document.getElementById('returnForm').querySelectorAll('input, select, textarea').forEach(function (control) {
      control.disabled = mode === 'details';
    });
    document.getElementById('completeReturnBtn').hidden = mode !== 'process';
    document.getElementById('inspectedBy').hidden = mode !== 'process';
    document.getElementById('inspectedBy').textContent = 'Inspection details are not saved to the database.';
    document.getElementById('detailsProcessBtn').hidden = true;
    document.getElementById('printReturnReceiptBtn').hidden = true;
    document.getElementById('closeDetailsBtn').hidden = true;
    document.getElementById('cancelReturnBtn').hidden = false;

    if (mode === 'process') {
      document.getElementById('returnReference').textContent = 'Assigned on completion';
      document.getElementById('borrowingReference').textContent = getBorrowingReference(record);
      document.getElementById('processView').querySelectorAll('input, select, textarea').forEach(function (control) {
        control.disabled = false;
      });
      openProcessView(record);
      document.getElementById('turnoverTime').focus();
      return;
    }

    openDetailsView(record);
    document.getElementById('detailsProcessBtn').focus();
  }

  function closeModal() {
    modalBackdrop.hidden = true;
    unlockPageScroll();
    activeRecord = null;
  }

  tbody.addEventListener('click', function (event) {
    const deleteButton = event.target.closest('button[data-delete-id]');
    if (deleteButton) {
      const deleteRecord = records.find(function (item) {
        return item.borrowingId === Number(deleteButton.dataset.deleteId);
      });
      if (!deleteRecord) return;
      window.confirmBorrowingDelete({
        borrowingId: deleteRecord.borrowingId,
        reference: deleteRecord.borrowingReference + ' — ' + deleteRecord.name,
        onDeleted: function () {
          loadRecords().catch(function (error) {
            console.error(error);
            showToast(error.message);
          });
        }
      });
      return;
    }

    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const record = records.find(function (item) { return item.id === Number(button.dataset.id); });
    if (record) openModal(record, button.dataset.action === 'process' ? 'process' : 'details');
  });

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      state.status = tab.dataset.status;
      state.page = 1;
      tabs.forEach(function (item) {
        const isSelected = item === tab;
        item.classList.toggle('active', isSelected);
        item.setAttribute('aria-selected', String(isSelected));
      });
      renderRows();
    });
  });

  searchInput.addEventListener('input', function () {
    state.search = searchInput.value.trim().toLowerCase();
    state.page = 1;
    renderRows();
  });

  prevBtn.addEventListener('click', function () {
    if (state.page > 1) {
      state.page -= 1;
      renderRows();
    }
  });
  nextBtn.addEventListener('click', function () {
    const totalPages = Math.ceil(getFilteredRecords().length / state.pageSize);
    if (state.page < totalPages) {
      state.page += 1;
      renderRows();
    }
  });

  document.getElementById('processEquipmentRows').addEventListener('click', function (event) {
    const button = event.target.closest('button[data-qty-step]');
    if (!button) return;
    const item = processItems[Number(button.dataset.itemIndex)];
    if (!item) return;
    item.quantityReturned = Math.max(0, Math.min(item.quantity, item.quantityReturned + Number(button.dataset.qtyStep)));
    const missingQuantity = processItems.reduce(function (sum, equipment) {
      return sum + equipment.quantity - equipment.quantityReturned;
    }, 0);
    if (missingQuantity > 0 && selectedProcessCondition === 'Good Condition') {
      selectedProcessCondition = 'Missing Items';
    } else if (missingQuantity === 0 && selectedProcessCondition === 'Missing Items') {
      selectedProcessCondition = 'Good Condition';
    }
    updateInspectionCounts();
  });

  document.querySelectorAll('.condition-option').forEach(function (button) {
    button.addEventListener('click', function () {
      selectedProcessCondition = button.dataset.condition;
      if (selectedProcessCondition === 'Missing Items' && processItems.every(function (item) {
        return item.quantityReturned === item.quantity;
      })) {
        const lastItem = processItems[processItems.length - 1];
        if (lastItem && lastItem.quantityReturned > 0) lastItem.quantityReturned -= 1;
      } else if (selectedProcessCondition === 'Good Condition') {
        processItems.forEach(function (item) { item.quantityReturned = item.quantity; });
      }
      updateInspectionCounts();
    });
  });

  document.getElementById('turnoverTime').addEventListener('input', function () {
    if (activeRecord) updateProcessTime(activeRecord);
  });
  document.getElementById('turnoverTime').addEventListener('change', function () {
    if (activeRecord) updateProcessTime(activeRecord);
  });
  document.getElementById('returnNotes').addEventListener('input', function (event) {
    document.getElementById('remarksCharacterCount').textContent = event.target.value.length;
  });

  returnForm.addEventListener('submit', function (event) {
    event.preventDefault();
    if (!activeRecord || modalMode !== 'process') return;

    const turnoverValue = document.getElementById('turnoverTime').value;
    const completeButton = document.getElementById('completeReturnBtn');
    completeButton.disabled = true;
    fetch('php/returns.php?action=complete', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        borrowing_id: activeRecord.borrowingId,
        return_date: turnoverValue
      })
    })
      .then(async function (response) {
        const data = await parseJsonResponse(response, 'Return request');
        if (!response.ok || !data.success) {
          throw new Error(data.message || 'Unable to save the return.');
        }
        return data;
      })
      .then(async function () {
        closeModal();
        try {
          await loadRecords();
        } catch (error) {
          console.error(error);
          showToast('Return was saved, but the list could not be refreshed: ' + error.message);
          return;
        }
        showToast('Return date and status saved. Inspection condition, quantities, and notes are not stored by the current database schema.');
      })
      .catch(function (error) {
        showToast(error.message);
      })
      .finally(function () {
        completeButton.disabled = false;
      });
  });

  document.getElementById('detailsProcessBtn').addEventListener('click', function () {
    if (activeRecord) openModal(activeRecord, 'process');
  });
  document.getElementById('printReturnReceiptBtn').addEventListener('click', function () {
    window.print();
  });

  modalBackdrop.addEventListener('click', function (event) {
    if (event.target === modalBackdrop || event.target.closest('[data-close-modal]')) closeModal();
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !modalBackdrop.hidden) closeModal();
  });

  // Administration Access Restriction
const adminWrapper = document.getElementById('adminDropdownWrapper');
const adminBtn = document.getElementById('adminDropdownBtn');

const restrictedOverlay = document.getElementById('restrictedOverlay');
const closeRestricted = document.getElementById('closeRestricted');

let isAdmin = false;
if (adminBtn) adminBtn.disabled = true;

async function loadLoggedInStaff() {
  const nameElement = document.getElementById('loggedInName');
  const roleElement = document.getElementById('loggedInRole');

  try {
    const response = await fetch('php/current_user.php', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    });
    const result = await parseJsonResponse(response, 'Staff profile API');

    if (!response.ok || !result.success) {
      throw new Error(result.message || 'Unable to load staff profile.');
    }

    const user = result.user;
    const role = (user.role || '').trim();
    nameElement.textContent = user.name || 'Unknown Staff';
    roleElement.textContent = role || 'Staff';
    document.body.dataset.role = role.toLowerCase();
    isAdmin = role.toLowerCase() === 'admin';
  } catch (error) {
    console.error('Profile loading error:', error);
    nameElement.textContent = 'Not logged in';
    roleElement.textContent = 'Guest';
    document.body.dataset.role = '';
    isAdmin = false;
  } finally {
    if (adminBtn) adminBtn.disabled = false;
  }
}

// Display the restriction modal
function showRestrictedModal() {
    if (restrictedOverlay) {
        restrictedOverlay.classList.remove('hidden');
    }
}

// Close the restriction modal
function hideRestrictedModal() {
    if (restrictedOverlay) {
        restrictedOverlay.classList.add('hidden');
    }
}

// Administration dropdown click
if (adminBtn && adminWrapper) {
    adminBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        // Staff accounts cannot access Administration
        if (!isAdmin) {
            adminWrapper.classList.remove('open');
            adminBtn.setAttribute('aria-expanded', 'false');

            showRestrictedModal();
            return;
        }

        // Admin accounts can access Administration
        const isOpen = adminWrapper.classList.toggle('open');

        adminBtn.setAttribute(
            'aria-expanded',
            String(isOpen)
        );
    });
}

// Close restriction modal using the Close button
if (closeRestricted) {
    closeRestricted.addEventListener('click', hideRestrictedModal);
}

// Close restriction modal when clicking outside the card
if (restrictedOverlay) {
    restrictedOverlay.addEventListener('click', (e) => {
        if (e.target === restrictedOverlay) {
            hideRestrictedModal();
        }
    });
}

loadLoggedInStaff();

// Close Administration dropdown when clicking outside
document.addEventListener('click', (e) => {
    if (
        adminWrapper &&
        !adminWrapper.contains(e.target)
    ) {
        adminWrapper.classList.remove('open');

        if (adminBtn) {
            adminBtn.setAttribute('aria-expanded', 'false');
        }
    }
});

  const mobileMenuButton = document.getElementById('mobileMenuBtn');
  const navLinks = document.getElementById('navLinks');
  if (mobileMenuButton && navLinks) {
    mobileMenuButton.addEventListener('click', function () {
      const isOpen = navLinks.classList.toggle('mobile-open');
      mobileMenuButton.setAttribute('aria-expanded', String(isOpen));
    });
  }

  document.getElementById('logoutBtn').addEventListener('click', function () {
    try {
      window.sessionStorage.removeItem('borrowhub_session');
      window.localStorage.removeItem('borrowhub_session');
    } catch (error) {}
    window.location.href = 'login.html';
  });

  renderRows();
  loadRecords().catch(function (error) {
    console.error(error);
    renderCounts();
    document.getElementById('emptyState').textContent = error.message;
    document.getElementById('emptyState').hidden = false;
    showToast(error.message);
  });
}());