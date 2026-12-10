(function () {
  'use strict';

  var overlayId = 'archiveHistoryOverlay';
  var pendingArchive = null;

  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function showToast(message, isError) {
    var container = document.getElementById('toastContainer');
    if (!container) {
      window.alert(message);
      return;
    }

    var toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    if (isError) {
      toast.style.background = '#b3261e';
      toast.style.borderColor = '#b3261e';
    }
    container.appendChild(toast);
    window.setTimeout(function () {
      toast.remove();
    }, 3200);
  }

  function ensureOverlay() {
    var overlay = document.getElementById(overlayId);
    if (overlay) return overlay;

    overlay = document.createElement('div');
    overlay.id = overlayId;
    overlay.className = 'overlay restricted-overlay hidden';
    overlay.innerHTML =
      '<section class="restricted-card" role="alertdialog" aria-modal="true" aria-labelledby="archiveHistoryTitle">' +
        '<div class="restricted-heading">' +
          '<span class="restricted-icon" aria-hidden="true">!</span>' +
          '<h2 id="archiveHistoryTitle">Archive History Record</h2>' +
        '</div>' +
        '<p id="archiveHistoryMessage"></p>' +
        '<div class="restricted-actions">' +
          '<button type="button" id="archiveHistoryCancel">Cancel</button>' +
          '<button type="button" id="archiveHistoryConfirm" style="background:#8a6500;">Archive</button>' +
        '</div>' +
      '</section>';

    document.body.appendChild(overlay);
    return overlay;
  }

  function closeOverlay() {
    var overlay = document.getElementById(overlayId);
    if (overlay) overlay.classList.add('hidden');
    pendingArchive = null;
  }

  function openOverlay(options) {
    var overlay = ensureOverlay();
    var message = overlay.querySelector('#archiveHistoryMessage');
    var confirmButton = overlay.querySelector('#archiveHistoryConfirm');
    var cancelButton = overlay.querySelector('#archiveHistoryCancel');

    pendingArchive = options;
    message.innerHTML =
      'Archive <strong>' +
      escapeHTML(options.reference || ('Borrowing #' + options.borrowingId)) +
      '</strong>? It will be hidden from History but kept in the database and can still be recovered by an administrator.';

    confirmButton.disabled = false;
    confirmButton.textContent = 'Archive';
    cancelButton.disabled = false;
    overlay.classList.remove('hidden');
    confirmButton.focus();

    confirmButton.onclick = function () {
      if (!pendingArchive) return;
      var record = pendingArchive;
      confirmButton.disabled = true;
      cancelButton.disabled = true;
      confirmButton.textContent = 'Archiving...';

      fetch('php/returns.php?action=archive', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({ borrowing_id: record.borrowingId })
      })
        .then(function (response) {
          return response.json().then(function (data) {
            if (!response.ok || !data.success) {
              throw new Error(data.message || 'Unable to archive the record.');
            }
            return data;
          });
        })
        .then(function (data) {
          closeOverlay();
          showToast(data.message || 'History record archived.');
          if (typeof record.onArchived === 'function') record.onArchived(data);
        })
        .catch(function (error) {
          showToast(error.message || 'Unable to archive the record.', true);
          confirmButton.disabled = false;
          cancelButton.disabled = false;
          confirmButton.textContent = 'Archive';
        });
    };

    cancelButton.onclick = closeOverlay;
    overlay.onclick = function (event) {
      if (event.target === overlay) closeOverlay();
    };
  }

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    var overlay = document.getElementById(overlayId);
    if (overlay && !overlay.classList.contains('hidden')) closeOverlay();
  });

  window.confirmBorrowingArchive = function (options) {
    if (!options || !options.borrowingId) return;
    openOverlay(options);
  };
}());
