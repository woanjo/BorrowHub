(function () {
  'use strict';

  let records = [];
  const state = {
    page: 1,
    pageSize: 6,
    search: '',
    month: '2026-10',
    status: 'All'
  };

  const tableBody = document.getElementById('historyTableBody');
  const searchInput = document.getElementById('historySearch');
  const monthSelect = document.getElementById('historyMonth');
  const statusTabs = Array.from(document.querySelectorAll('.history-status-tab'));
  const modalBackdrop = document.getElementById('historyModalBackdrop');

  function syncModalOffset() {
    const navbar = document.querySelector('.navbar-wrapper');
    document.documentElement.style.setProperty('--history-navbar-height', navbar.offsetHeight + 'px');
  }

  function lockPageScroll() {
    document.body.classList.add('modal-open');
  }

  function unlockPageScroll() {
    document.body.classList.remove('modal-open');
  }

  syncModalOffset();
  window.addEventListener('resize', syncModalOffset);
  state.month = monthSelect.value;

  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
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

  function populateMonthOptions() {
    const months = Array.from(new Set(records.map(getMonthKey).filter(Boolean))).sort().reverse();
    monthSelect.replaceChildren(new Option('All Date Ranges', 'All'));
    months.forEach(month => {
      const [year, monthNumber] = month.split('-').map(Number);
      const label = new Date(year, monthNumber - 1, 1).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric'
      });
      monthSelect.add(new Option(label, month));
    });
    monthSelect.value = 'All';
    state.month = 'All';
  }

  function getMonthKey(record) {
    const match = String(record.returnedAt || record.borrowedAt || record.reservationAt || '').match(/^(\d{4})-(\d{2})/);
    return match ? match[1] + '-' + match[2] : '';
  }

  function parseDateTime(value) {
    if (!value) return null;
    const dateOnly = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const date = dateOnly
      ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
      : new Date(String(value).replace(' ', 'T'));
    return Number.isNaN(date.getTime()) ? null : date;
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

  function formatDateTime(value) {
    if (!value) return 'Not recorded';
    const date = parseDateTime(value);
    if (!date) return 'Not recorded';

    const formattedDate = date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value))
      ? formattedDate
      : formattedDate + ' • ' + date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  }

  function isLate(record) {
    if (!record.returnedAt || !record.dueAt) return false;
    const returnedAt = parseDateTime(record.returnedAt);
    const dueAt = parseDateTime(record.dueAt);
    return Boolean(returnedAt && dueAt && returnedAt > dueAt);
  }

  function getTransactionStatus(record) {
    const sourceStatus = String(record.transactionStatus || record.status || '').trim();
    const normalizedStatus = sourceStatus.toLowerCase();

    if (record.returnedAt || normalizedStatus === 'returned') {
      return isLate(record) ? 'Returned Late' : 'Returned';
    }
    if (normalizedStatus === 'reserved') return 'Reserved';
    if (normalizedStatus === 'cancelled' || normalizedStatus === 'canceled') return 'Cancelled';
    if (normalizedStatus === 'rejected') return 'Rejected';

    const dueAt = parseDateTime(record.dueAt);
    if (dueAt) {
      const now = new Date();
      if (dueAt.getTime() <= now.getTime()) return 'Overdue';
      if (dueAt.toDateString() === now.toDateString()) return 'Due Today';
    }

    return normalizedStatus === 'pending' || !sourceStatus ? 'Borrowed' : sourceStatus;
  }

  function normalizeRecord(record) {
    const purok = record.purok || '';
    return {
      id: Number(record.id),
      borrowingId: Number(record.borrowingId),
      borrowingReference: record.borrowingReference || 'Borrowing #' + record.id,
      name: record.name || 'Unknown borrower',
      memberCode: record.memberCode || '',
      contact: record.contactNumber || 'Not provided',
      email: record.email || '',
      purok: purok,
      address: record.address || '',
      memberStatus: record.memberStatus || '',
      equipment: record.equipment || 'No equipment recorded',
      equipmentRows: Array.isArray(record.equipmentRows) ? record.equipmentRows : [],
      reservationAt: record.reservationAt,
      borrowedAt: record.borrowedAt,
      dueAt: record.dueAt,
      returnedAt: record.returnedAt,
      returnCondition: record.returnCondition || '',
      returnRemarks: record.returnRemarks || '',
      status: getTransactionStatus(record)
    };
  }

  function getFilteredRecords() {
    return records.filter(record => {
      const searchText = [record.name, record.memberCode, record.contact, record.email, record.address, record.purok, record.equipment, record.borrowingReference].join(' ').toLowerCase();
      const statusMatches = state.status === 'All' || record.status === state.status;
      return searchText.includes(state.search)
        && (state.month === 'All' || getMonthKey(record) === state.month)
        && statusMatches;
    });
  }

  function renderCounts() {
    document.getElementById('totalTransactionCount').textContent = String(records.length);
    document.getElementById('completedReturnCount').textContent = String(records.filter(record => (
      record.status === 'Returned' || record.status === 'Returned Late'
    )).length);
  }

  function getStatusClass(status) {
    if (status === 'Returned Late') return 'history-late';
    if (status === 'Overdue') return 'overdue';
    if (status === 'Due Today') return 'history-due-today';
    if (status === 'Reserved' || status === 'Cancelled') return 'history-reserved';
    return 'green';
  }

  function renderRows(page) {
    renderCounts();
    const filtered = getFilteredRecords();
    const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
    state.page = Math.min(page || state.page, totalPages);
    const start = (state.page - 1) * state.pageSize;
    const visible = filtered.slice(start, start + state.pageSize);

    tableBody.innerHTML = visible.map(record => {
      const archiveButton = record.status === 'Returned' || record.status === 'Returned Late' || record.status === 'Cancelled'
        ? `<button type="button" class="history-archive-btn admin-only-action" data-archive-history-id="${record.borrowingId}" aria-label="Archive history record" title="Archive record"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h18v5H3z"/><path d="M5 9v11h14V9M10 13h4"/></svg></button>`
        : '';
      return `
        <tr>
          <td><div class="td-borrower-name">${escapeHTML(record.name)}</div><div class="td-borrower-sub">${escapeHTML(record.memberCode || record.purok || '')}</div></td>
          <td class="td-equipment">${escapeHTML(record.equipment)}</td>
          <td class="td-date">${escapeHTML(formatDate(record.borrowedAt || record.reservationAt))}</td>
          <td class="td-date">${escapeHTML(formatDate(record.dueAt))}</td>
          <td class="td-due-date ${record.status === 'Overdue' || record.status === 'Returned Late' ? 'bold-red' : ''}">${escapeHTML(formatDate(record.returnedAt))}</td>
          <td><span class="status-badge ${getStatusClass(record.status)}"><span class="status-dot"></span>${escapeHTML(record.status)}</span></td>
          <td class="history-action-cell"><div class="history-action-group"><button type="button" class="history-view-btn" data-history-id="${record.borrowingId}">View<br>Details</button>${archiveButton}</div></td>
        </tr>`;
    }).join('');

    const emptyState = document.getElementById('historyEmpty');
    emptyState.classList.toggle('visible', !visible.length);
    if (!visible.length) {
      const hasFilters = state.search !== '' || state.month !== 'All' || state.status !== 'All';
      emptyState.textContent = records.length === 0
        ? 'No borrowing transactions are saved yet.'
        : hasFilters
          ? 'No transactions match your search or filter.'
          : 'No borrowing transactions match the current view.';
    }
    document.getElementById('historyPaginationSummary').textContent = filtered.length
      ? 'Showing ' + (start + 1) + ' - ' + Math.min(start + state.pageSize, filtered.length) + ' of ' + filtered.length + ' records'
      : 'Showing 0 records';
    document.getElementById('historyPageIndicator').textContent = 'Page ' + state.page + ' of ' + totalPages;
    document.getElementById('historyPrevBtn').disabled = state.page <= 1;
    document.getElementById('historyNextBtn').disabled = state.page >= totalPages;
  }

  function loadRecords() {
    return fetch('php/returns.php?action=get&include_cancelled=1', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' }
    })
      .then(response => parseJsonResponse(response, 'History API').then(data => {
        if (!response.ok || !data.success || !Array.isArray(data.records)) {
          throw new Error(data.message || 'Unable to load borrowing history.');
        }
        return data.records;
      }))
      .then(data => {
        records = data.map(normalizeRecord);
        populateMonthOptions();
        renderRows(1);
      });
  }

  function findRecord(id) {
    return records.find(record => String(record.borrowingId) === id);
  }

  function openDetails(id) {
    const record = findRecord(id);
    if (!record) return;
    document.getElementById('historyModalReference').textContent = record.borrowingReference + ' • ' + record.status;
    document.getElementById('historyDetailName').textContent = record.name;
    document.getElementById('historyDetailMemberCode').textContent = record.memberCode || 'Not recorded';
    document.getElementById('historyDetailContact').textContent = record.contact;
    document.getElementById('historyDetailEmail').textContent = record.email || 'Not recorded';
    document.getElementById('historyDetailAddress').textContent = [record.address, record.purok].filter(Boolean).join(', ') || 'Not recorded';
    document.getElementById('historyDetailMemberStatus').textContent = record.memberStatus || 'Not recorded';
    document.getElementById('historyDetailReservation').textContent = formatDateTime(record.reservationAt);
    document.getElementById('historyDetailBorrowed').textContent = formatDateTime(record.borrowedAt);
    document.getElementById('historyDetailExpected').textContent = formatDateTime(record.dueAt);
    document.getElementById('historyDetailActual').textContent = formatDateTime(record.returnedAt);
    const hasReturned = record.status === 'Returned' || record.status === 'Returned Late';
    document.getElementById('historyDetailCondition').textContent = hasReturned
      ? record.returnCondition || 'Not recorded.'
      : 'Not applicable until the return is processed.';
    document.getElementById('historyDetailStaff').textContent = 'Not recorded';
    document.getElementById('historyDetailNotes').textContent = hasReturned
      ? record.returnRemarks || 'No inspection remarks recorded.'
      : 'No return inspection has been recorded.';

    const items = record.equipmentRows;
    document.getElementById('historyDetailItems').innerHTML = items.map(item => `
      <div class="history-item">
        <div><strong>${escapeHTML(item.name)}</strong></div>
        <strong>${escapeHTML(item.quantity == null ? 'Quantity not recorded' : item.quantity + ' ' + (item.unit || 'units'))}</strong>
      </div>`).join('');

    modalBackdrop.classList.add('active');
    lockPageScroll();
    document.getElementById('historyModalCloseFooter').focus();
  }

  function closeDetails() {
    modalBackdrop.classList.remove('active');
    unlockPageScroll();
  }

  tableBody.addEventListener('click', event => {
    const archiveButton = event.target.closest('[data-archive-history-id]');
    if (archiveButton) {
      const record = findRecord(archiveButton.dataset.archiveHistoryId);
      if (!record) return;
      window.confirmBorrowingArchive({
        borrowingId: record.borrowingId,
        reference: record.borrowingReference + ' — ' + record.name,
        onArchived: function () {
          loadRecords().catch(function (error) {
            console.error(error);
            document.getElementById('historyEmpty').textContent = error.message;
            document.getElementById('historyEmpty').classList.add('visible');
          });
        }
      });
      return;
    }

    const button = event.target.closest('[data-history-id]');
    if (button) openDetails(button.dataset.historyId);
  });
  document.getElementById('historyModalClose').addEventListener('click', closeDetails);
  document.getElementById('historyModalCloseFooter').addEventListener('click', closeDetails);
  modalBackdrop.addEventListener('click', event => {
    if (event.target === modalBackdrop) closeDetails();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && modalBackdrop.classList.contains('active')) closeDetails();
  });

  searchInput.addEventListener('input', function () {
    state.search = this.value.trim().toLowerCase();
    state.page = 1;
    renderRows(1);
  });
  monthSelect.addEventListener('change', function () {
    state.month = this.value;
    state.page = 1;
    renderRows(1);
  });
  statusTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      state.status = tab.dataset.status;
      state.page = 1;
      statusTabs.forEach(item => {
        const selected = item === tab;
        item.classList.toggle('active', selected);
        item.setAttribute('aria-selected', String(selected));
      });
      renderRows(1);
    });
  });
  document.getElementById('historyPrevBtn').addEventListener('click', function () {
    if (state.page > 1) {
      renderRows(state.page - 1);
    }
  });
  document.getElementById('historyNextBtn').addEventListener('click', function () {
    const totalPages = Math.ceil(getFilteredRecords().length / state.pageSize);
    if (state.page < totalPages) {
      renderRows(state.page + 1);
    }
  });

  const mobileMenuButton = document.getElementById('mobileMenuBtn');
  const navLinks = document.getElementById('navLinks');
  mobileMenuButton.addEventListener('click', () => {
    const open = navLinks.classList.toggle('mobile-open');
    mobileMenuButton.setAttribute('aria-expanded', String(open));
  });
  document.getElementById('logoutBtn').addEventListener('click', function () {
    try {
      window.sessionStorage.removeItem('borrowhub_session');
      window.localStorage.removeItem('borrowhub_session');
    } catch (error) {}
    window.location.href = 'login.html';
  });

  const adminDropdownWrapper = document.getElementById('adminDropdownWrapper');
  const adminDropdownButton = document.getElementById('adminDropdownBtn');
  const restrictedOverlay = document.getElementById('restrictedOverlay');
  const closeRestricted = document.getElementById('closeRestricted');
  let isAdmin = false;
  if (adminDropdownButton) adminDropdownButton.disabled = true;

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
      if (adminDropdownButton) adminDropdownButton.disabled = false;
    }
  }

  function hideRestrictedModal() {
    if (restrictedOverlay) restrictedOverlay.classList.add('hidden');
  }

  if (adminDropdownWrapper && adminDropdownButton) {
    adminDropdownButton.addEventListener('click', () => {
      if (!isAdmin) {
        adminDropdownWrapper.classList.remove('open');
        adminDropdownButton.setAttribute('aria-expanded', 'false');
        if (restrictedOverlay) restrictedOverlay.classList.remove('hidden');
        return;
      }
      const open = adminDropdownWrapper.classList.toggle('open');
      adminDropdownButton.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', event => {
      if (!adminDropdownWrapper.contains(event.target)) {
        adminDropdownWrapper.classList.remove('open');
        adminDropdownButton.setAttribute('aria-expanded', 'false');
      }
    });
  }

  document.addEventListener('click', event => {
    if (navLinks && mobileMenuButton && !event.target.closest('.navbar')) {
      navLinks.classList.remove('mobile-open');
      mobileMenuButton.setAttribute('aria-expanded', 'false');
    }
  });

  if (closeRestricted) closeRestricted.addEventListener('click', hideRestrictedModal);
  if (restrictedOverlay) {
    restrictedOverlay.addEventListener('click', event => {
      if (event.target === restrictedOverlay) hideRestrictedModal();
    });
  }

  loadLoggedInStaff();
  loadRecords().catch(error => {
    console.error(error);
    document.getElementById('historyEmpty').textContent = error.message;
    document.getElementById('historyEmpty').classList.add('visible');
    renderCounts();
  });
}());