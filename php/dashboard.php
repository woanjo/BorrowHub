<?php
header('Content-Type: application/json; charset=utf-8');
date_default_timezone_set('Asia/Manila');

require_once __DIR__ . '/db.php';

try {
    // 1. Fetch all equipment rows via your stored function
    $equipStmt = $pdo->query("
        SELECT
            equipment_id,
            category_id,
            categoryname,
            equipmentname,
            quantity,
            status
        FROM public.get_equipment_list()
    ");
    $equipmentRows = $equipStmt->fetchAll();

    // 2. Fetch all categories so every category appears in the progress bar panel
    $catStmt = $pdo->query("
        SELECT category_id, categoryname
        FROM public.equipment_category
        ORDER BY categoryname ASC
    ");
    $categoryRows = $catStmt->fetchAll();

    // 3. Aggregate Equipment KPI totals and per-category availability
    $totalEquipment       = 0;
    $availableEquipment   = 0;
    $borrowedEquipment    = 0;
    $maintenanceEquipment = 0;

    $categoryMap = [];
    foreach ($categoryRows as $cat) {
        $catId = (int) $cat['category_id'];
        $categoryMap[$catId] = [
            'name'      => $cat['categoryname'],
            'available' => 0,
            'total'     => 0
        ];
    }

    foreach ($equipmentRows as $row) {
        $qty    = (int) ($row['quantity'] ?? 0);
        $status = $row['status'] ?? 'Available';
        $catId  = (int) ($row['category_id'] ?? 0);

        $totalEquipment += $qty;

        if ($status === 'Available') {
            $availableEquipment += $qty;
        } elseif ($status === 'Borrowed' || $status === 'Reserved') {
            $borrowedEquipment += $qty;
        } elseif ($status === 'Unavailable') {
            $maintenanceEquipment += $qty;
        }

        if (isset($categoryMap[$catId])) {
            $categoryMap[$catId]['total'] += $qty;
            if ($status === 'Available') {
                $categoryMap[$catId]['available'] += $qty;
            }
        }
    }

    // 4. Fetch Borrowing & Overdue data from groupmates' tables
    $overdueReturns = 0;
    $overdueList    = [];
    $transactions   = [];
    $borrowingNote  = null;

    try {
        $borrowStmt = $pdo->query("
            SELECT
                b.borrowing_id,
                b.borrowdate,
                b.reservationdate,
                b.duedate,
                b.returndate,
                b.status,
                b.purpose,
                br.firstname,
                br.lastname,
                br.borrower_code,
                br.purok,
                br.street_address,
                COALESCE(
                    STRING_AGG(e.equipmentname || ' (' || bi.quantity || ')', ', ' ORDER BY e.equipmentname),
                    'No items listed'
                ) AS equipment_list
            FROM public.borrowing b
            JOIN public.borrower br ON br.borrower_id = b.borrower_id
            LEFT JOIN public.borrowing_item bi ON bi.borrowing_id = b.borrowing_id
            LEFT JOIN public.equipment e ON e.equipment_id = bi.equipment_id
            WHERE LOWER(b.status::text) <> 'archived'
            GROUP BY
                b.borrowing_id,
                b.borrowdate,
                b.reservationdate,
                b.duedate,
                b.returndate,
                b.status,
                b.purpose,
                br.firstname,
                br.lastname,
                br.borrower_code,
                br.purok,
                br.street_address
            ORDER BY COALESCE(b.borrowdate, b.reservationdate) DESC, b.borrowing_id DESC
        ");
        $borrowingRows = $borrowStmt->fetchAll();

        $now = new DateTime();

        foreach ($borrowingRows as $row) {
            $fullName = trim(($row['firstname'] ?? '') . ' ' . ($row['lastname'] ?? ''));
            if ($fullName === '') {
                $fullName = 'Unknown Borrower';
            }

            // Build subtitle / Purok label
            $subParts = [];
            if (!empty($row['purok'])) {
                $subParts[] = 'Purok ' . $row['purok'];
            }
            if (!empty($row['borrower_code'])) {
                $subParts[] = $row['borrower_code'];
            } elseif (!empty($row['street_address'])) {
                $subParts[] = $row['street_address'];
            }
            $subLabel = implode(' • ', $subParts);

            $rawStatus   = trim((string) ($row['status'] ?? 'Borrowed'));
            $lowerStatus = strtolower($rawStatus);
            $isReturned  = !empty($row['returndate']) || $lowerStatus === 'returned';

            $dueDt = !empty($row['duedate']) ? new DateTime($row['duedate']) : null;
            $isOverdue = !$isReturned && (
                $lowerStatus === 'overdue' ||
                ($dueDt !== null && $dueDt < $now && in_array($lowerStatus, ['borrowed', 'active', 'overdue'], true))
            );

            // Add to Overdue KPI and Overdue Borrowings card
            if ($isOverdue) {
                $overdueReturns++;

                $daysOverdue = 0;
                if ($dueDt !== null && $dueDt < $now) {
                    $daysOverdue = (int) $dueDt->diff($now)->days;
                }

                $dueText = $dueDt ? $dueDt->format('M d, Y') : 'No due date';
                $dueLabel = $daysOverdue > 0
                    ? "Due {$dueText} ({$daysOverdue} " . ($daysOverdue === 1 ? 'day' : 'days') . " overdue)"
                    : "Due {$dueText} (Overdue today)";

                $overdueList[] = [
                    'borrowerName' => $fullName,
                    'organization' => $subLabel,
                    'equipment'    => $row['equipment_list'],
                    'dueLabel'     => $dueLabel
                ];
            }

            // Format status badge & dates for Recent Borrowing Transactions table
            if ($isOverdue) {
                $displayStatus = 'Overdue';
                $badgeType     = 'overdue';
                $dueStyle      = 'bold-red';
            } elseif ($isReturned) {
                $displayStatus = 'Returned';
                $badgeType     = 'returned';
                $dueStyle      = '';
            } elseif ($lowerStatus === 'reserved') {
                $displayStatus = 'Reserved';
                $badgeType     = 'reserved';
                $dueStyle      = 'bold-dark';
            } else {
                $displayStatus = ucfirst($rawStatus !== '' ? $rawStatus : 'Borrowed');
                $badgeType     = 'borrowed';
                $dueStyle      = 'bold-dark';
            }

            $borrowDateRaw = $row['borrowdate'] ?? $row['reservationdate'] ?? null;
            $dateBorrowedFormatted = $borrowDateRaw
                ? (new DateTime($borrowDateRaw))->format('M d, Y')
                : '--';
            $dueDateFormatted = $dueDt ? $dueDt->format('M d, Y') : '--';

            $transactions[] = [
                'name'         => $fullName,
                'subtext'      => $subLabel,
                'equipment'    => $row['equipment_list'],
                'dateBorrowed' => $dateBorrowedFormatted,
                'dueDate'      => $dueDateFormatted,
                'status'       => $displayStatus,
                'badgeType'    => $badgeType,
                'dueStyle'     => $dueStyle,
                'isOverdueRow' => $isOverdue
            ];
        }
    } catch (PDOException $borrowingErr) {
        // Keeps equipment cards working if borrowhub_staff needs SELECT grant on borrowing tables
        $borrowingNote = $borrowingErr->getMessage();
    }

    echo json_encode([
        'success' => true,
        'kpis' => [
            'totalEquipment'       => $totalEquipment,
            'availableEquipment'   => $availableEquipment,
            'borrowedEquipment'    => $borrowedEquipment,
            'maintenanceEquipment' => $maintenanceEquipment,
            'overdueReturns'       => $overdueReturns
        ],
        'categories'    => array_values($categoryMap),
        'overdue'       => $overdueList,
        'transactions'  => $transactions,
        'borrowingNote' => $borrowingNote
    ]);
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => $e->getMessage()
    ]);
}