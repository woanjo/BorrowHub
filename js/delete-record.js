(function () {
  'use strict';

  var overlayId = 'deleteRecordOverlay';
  var pendingDelete = null;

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
      '<section class="restricted-card" role="alertdialog" aria-modal="true" aria-labelledby="deleteRecordTitle">' +
        '<div class="restricted-heading">' +
          '<span class="restricted-icon" aria-hidden="true">!</span>' +
          '<h2 id="deleteRecordTitle">Delete Record</h2>' +
        '</div>' +
        '<p id="deleteRecordMessage"></p>' +
        '<div class="restricted-actions">' +
          '<button type="button" id="deleteRecordCancel">Cancel</button>' +
          '<button type="button" id="deleteRecordConfirm" style="background:#b3261e;">Delete</button>' +
        '</div>' +
      '</section>';

    document.body.appendChild(overlay);
    return overlay;
  }

  function closeOverlay() {
    var overlay = document.getElementById(overlayId);
    if (overlay) overlay.classList.add('hidden');
    pendingDelete = null;
  }

  function openOverlay(options) {
    var overlay = ensureOverlay();
    var message = overlay.querySelector('#deleteRecordMessage');
    var confirmButton = overlay.querySelector('#deleteRecordConfirm');
    var cancelButton = overlay.querySelector('#deleteRecordCancel');

    pendingDelete = options;
    message.innerHTML =
      'Are you sure you want to delete <strong>' +
      escapeHTML(options.reference || ('Borrowing #' + options.borrowingId)) +
      '</strong>? This permanently removes the borrowing record and its equipment items. This action cannot be undone.';

    confirmButton.disabled = false;
    confirmButton.textContent = 'Delete';
    cancelButton.disabled = false;
    overlay.classList.remove('hidden');
    confirmButton.focus();

    confirmButton.onclick = function () {
      if (!pendingDelete) return;
      var record = pendingDelete;
      confirmButton.disabled = true;
      cancelButton.disabled = true;
      confirmButton.textContent = 'Deleting...';

      fetch('php/returns.php?action=delete', {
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
              throw new Error(data.message || 'Unable to delete the record.');
            }
            return data;
          });
        })
        .then(function (data) {
          closeOverlay();
          showToast(data.message || 'Borrowing record deleted.');
          if (typeof record.onDeleted === 'function') record.onDeleted(data);
        })
        .catch(function (error) {
          showToast(error.message || 'Unable to delete the record.', true);
          confirmButton.disabled = false;
          cancelButton.disabled = false;
          confirmButton.textContent = 'Delete';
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

  window.confirmBorrowingDelete = function (options) {
    if (!options || !options.borrowingId) return;
    openOverlay(options);
  };
}());
