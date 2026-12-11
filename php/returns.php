<?php
session_start();

header('Content-Type: application/json; charset=utf-8');

if (!isset($_SESSION['staff'])) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'Please log in first.'
    ]);
    exit;
}

require_once __DIR__ . '/db.php';

function respond($success, $message, $data = [], $statusCode = 200)
{
    http_response_code($statusCode);
    echo json_encode(array_merge([
        'success' => $success,
        'message' => $message
    ], $data));
    exit;
}

function setAuditActor(PDO $pdo): void
{
    $staffId = $_SESSION['staff']['staff_id'] ?? '';

    $stmt = $pdo->prepare(
        "SELECT set_config('app.changed_by', :staff_id, true)"
    );

    $stmt->execute([
        ':staff_id' => (string)$staffId
    ]);
}

function requireAdmin(): void
{
    $role = strtolower(trim((string) (
        $_SESSION['staff']['role']
        ?? $_SESSION['role']
        ?? ''
    )));

    if ($role !== 'admin') {
        respond(
            false,
            'Access restricted. Only an admin can archive a history record.',
            [],
            403
        );
    }
}

$action = $_GET['action'] ?? '';

try {
    if ($action === 'get' && $_SERVER['REQUEST_METHOD'] === 'GET') {
        $includeCancelled = ($_GET['include_cancelled'] ?? '') === '1';
        $statusCondition = $includeCancelled
            ? "LOWER(b.status::text) <> 'rejected'"
            : "LOWER(b.status::text) NOT IN ('cancelled', 'canceled', 'rejected')";
        $sql = "
            SELECT
                b.borrowing_id,
                b.reservationdate,
                b.borrowdate,
                b.duedate,
                b.returndate,
                b.return_condition,
                b.return_remarks,
                b.status,
                b.is_active,
                br.borrower_code,
                br.firstname,
                br.middlename,
                br.lastname,
                br.contactnumber,
                br.email,
                br.purok,
                br.street_address,
                br.standing_status,
                bi.equipment_id,
                e.equipmentname,
                to_jsonb(bi) AS item_data
            FROM public.borrowing AS b
            JOIN public.borrower AS br
                ON br.borrower_id = b.borrower_id
            LEFT JOIN public.borrowing_item AS bi
                ON bi.borrowing_id = b.borrowing_id
            LEFT JOIN public.equipment AS e
                ON e.equipment_id = bi.equipment_id
            WHERE b.is_active = TRUE
              AND {$statusCondition}
            ORDER BY COALESCE(b.borrowdate, b.reservationdate) DESC NULLS LAST,
                b.borrowing_id DESC,
                bi.equipment_id
        ";

        $stmt = $pdo->query($sql);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $records = [];

        foreach ($rows as $row) {
            $id = (int) $row['borrowing_id'];
            if (!isset($records[$id])) {
                $fullName = trim(
                    $row['firstname'] . ' ' .
                    ($row['middlename'] ?? '') . ' ' .
                    $row['lastname']
                );
                $returned = $row['returndate'] !== null
                    || strtolower(trim((string) $row['status'])) === 'returned';

                $records[$id] = [
                    'id' => $id,
                    'borrowingId' => $id,
                    'borrowingReference' => 'Borrowing #' . $id,
                    'memberCode' => $row['borrower_code'],
                    'name' => $fullName,
                    'contactNumber' => $row['contactnumber'],
                    'email' => $row['email'],
                    'purok' => $row['purok'] === null ? '' : 'Purok ' . $row['purok'],
                    'address' => $row['street_address'],
                    'memberStatus' => $row['standing_status'],
                    'reservationAt' => $row['reservationdate'],
                    'borrowedAt' => $row['borrowdate'],
                    'dueAt' => $row['duedate'],
                    'returnedAt' => $row['returndate'],
                    'returnCondition' => $row['return_condition'],
                    'returnRemarks' => $row['return_remarks'],
                    'transactionStatus' => trim((string) $row['status']),
                    'status' => $returned ? 'Returned' : 'Pending',
                    'equipmentRows' => []
                ];
            }

            if ($row['equipment_id'] === null) {
                continue;
            }

            $itemData = is_array($row['item_data'])
                ? $row['item_data']
                : json_decode($row['item_data'] ?? '{}', true);
            if (!is_array($itemData)) {
                $itemData = [];
            }
            $quantity = null;
            foreach ([
                'quantity',
                'qty',
                'borrowed_quantity',
                'item_quantity',
                'quantity_borrowed',
                'borrowed_qty',
                'qty_borrowed'
            ] as $quantityKey) {
                if (isset($itemData[$quantityKey]) && is_numeric($itemData[$quantityKey])) {
                    $quantity = (int) $itemData[$quantityKey];
                    break;
                }
            }

            $unit = 'units';
            foreach (['unit', 'unit_name'] as $unitKey) {
                if (!empty($itemData[$unitKey])) {
                    $unit = (string) $itemData[$unitKey];
                    break;
                }
            }

            $records[$id]['equipmentRows'][] = [
                'name' => $row['equipmentname'] ?? 'Equipment #' . $row['equipment_id'],
                'quantity' => $quantity,
                'unit' => $unit,
                'inventoryId' => 'Equipment ID ' . $row['equipment_id'],
                'restockBay' => ''
            ];
        }

        foreach ($records as &$record) {
            $record['equipment'] = implode(', ', array_column($record['equipmentRows'], 'name'));
            $record['items'] = implode(', ', array_map(function ($item) {
                $quantity = $item['quantity'] === null ? 'quantity not recorded' : $item['quantity'] . ' ' . $item['unit'];
                return $item['name'] . ' (' . $quantity . ')';
            }, $record['equipmentRows']));

        }
        unset($record);

        respond(true, 'Borrowing records retrieved successfully.', [
            'records' => array_values($records)
        ]);
    }

    if ($action === 'complete' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $data = json_decode(file_get_contents('php://input'), true);
        $borrowingId = filter_var($data['borrowing_id'] ?? null, FILTER_VALIDATE_INT);
        $returnDate = trim($data['return_date'] ?? '');
        $condition = trim($data['condition'] ?? '');
        $remarks = trim($data['remarks'] ?? '');
        $remarksTooLong = preg_match('/\A.{301}/us', $remarks);

        if ($remarksTooLong === false) {
            respond(false, 'Remarks must be valid UTF-8 text.', [], 422);
        }

        if (
            !$borrowingId ||
            $borrowingId < 1 ||
            $returnDate === '' ||
            !in_array($condition, ['Good Condition', 'Damaged', 'Missing Items'], true) ||
            $remarksTooLong === 1
        ) {
            respond(false, 'A valid borrowing ID, return date, condition, and remarks are required.', [], 422);
        }

        $parsedDate = DateTime::createFromFormat('!Y-m-d\TH:i', $returnDate);
        $dateErrors = DateTime::getLastErrors();
        if (
            !$parsedDate ||
            ($dateErrors !== false && ($dateErrors['warning_count'] || $dateErrors['error_count'])) ||
            $parsedDate->format('Y-m-d\TH:i') !== $returnDate
        ) {
            respond(false, 'The return date is invalid.', [], 422);
        }

        $pdo->beginTransaction();
        setAuditActor($pdo);
        $stmt = $pdo->prepare("
            CALL public.process_return(
                :borrowing_id,
                CAST(:return_date AS timestamp without time zone),
                :condition,
                :remarks
            )
        ");
        $stmt->execute([
            ':borrowing_id' => $borrowingId,
            ':return_date' => $parsedDate->format('Y-m-d H:i:s'),
            ':condition' => $condition,
            ':remarks' => $remarks === '' ? null : $remarks
        ]);
        $pdo->commit();

        respond(true, 'Return date, condition, and remarks saved.');
    }

    if ($action === 'archive' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        requireAdmin();

        $data = json_decode(file_get_contents('php://input'), true);
        if (!is_array($data)) {
            respond(false, 'Invalid request data.', [], 422);
        }

        $borrowingId = filter_var(
            $data['borrowing_id'] ?? null,
            FILTER_VALIDATE_INT
        );

        if (!$borrowingId || $borrowingId < 1) {
            respond(false, 'Invalid borrowing ID.', [], 422);
        }

        $pdo->beginTransaction();
        setAuditActor($pdo);
        $stmt = $pdo->prepare('CALL public.archive_history(:borrowing_id)');
        $stmt->execute([':borrowing_id' => $borrowingId]);
        $pdo->commit();

        respond(true, 'History record archived successfully.', [
            'borrowing_id' => $borrowingId
        ]);
    }

    respond(false, 'Invalid action or request method.', [], 400);
} catch (PDOException $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('Return records error: ' . $e->getMessage());
    if ($e->getCode() === 'P0001') {
        respond(false, $e->errorInfo[2] ?? 'The transaction does not meet the requirements for this action.', [], 409);
    }
    respond(false, 'Unable to process return records. Check the borrowing database schema and permissions.', [], 500);
} catch (Exception $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('Return records error: ' . $e->getMessage());
    respond(false, 'Unable to process the return request.', [], 500);
}
