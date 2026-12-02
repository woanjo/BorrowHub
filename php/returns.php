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

$action = $_GET['action'] ?? '';

try {
    if ($action === 'get' && $_SERVER['REQUEST_METHOD'] === 'GET') {
        $sql = "
            SELECT
                b.borrowing_id,
                b.borrowdate,
                b.duedate,
                b.returndate,
                b.status,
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
            WHERE LOWER(b.status::text) NOT IN ('cancelled', 'canceled', 'rejected')
            ORDER BY b.borrowdate DESC, b.borrowing_id DESC, bi.equipment_id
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
                    'borrowedAt' => $row['borrowdate'],
                    'dueAt' => $row['duedate'],
                    'returnedAt' => $row['returndate'],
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
            foreach (['quantity', 'qty', 'borrowed_quantity', 'item_quantity'] as $quantityKey) {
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

        if (!$borrowingId || $borrowingId < 1 || $returnDate === '') {
            respond(false, 'A valid borrowing ID and return date are required.', [], 422);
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

        $stmt = $pdo->prepare("
            UPDATE public.borrowing
            SET returndate = :return_date,
                status = 'Returned'
            WHERE borrowing_id = :borrowing_id
              AND returndate IS NULL
              AND LOWER(status::text) NOT IN ('returned', 'cancelled', 'canceled', 'rejected')
            RETURNING borrowing_id
        ");
        $stmt->execute([
            ':return_date' => $parsedDate->format('Y-m-d H:i:s'),
            ':borrowing_id' => $borrowingId
        ]);

        if (!$stmt->fetchColumn()) {
            respond(false, 'Borrowing record was not found or has already been returned.', [], 409);
        }

        respond(true, 'Return date and status saved.', [
            'inspectionDetailsSaved' => false
        ]);
    }

    respond(false, 'Invalid action or request method.', [], 400);
} catch (PDOException $e) {
    error_log('Return records error: ' . $e->getMessage());
    respond(false, 'Unable to process return records. Check the borrowing database schema and permissions.', [], 500);
} catch (Exception $e) {
    error_log('Return records error: ' . $e->getMessage());
    respond(false, 'Unable to process the return request.', [], 500);
}
