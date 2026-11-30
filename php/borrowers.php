<?php
session_start();

header('Content-Type: application/json; charset=utf-8');

// ==========================================
// CHECK LOGIN
// ==========================================
if (!isset($_SESSION['staff'])) {
    http_response_code(401);
    echo json_encode([
        'success' => false,
        'message' => 'Please log in first.'
    ]);
    exit;
}

require_once __DIR__ . '/db.php';

// ==========================================
// ACTIVITY LOGGING 
// ==========================================
function setAuditActor(PDO $pdo): void
{
    $staffId = $_SESSION['staff']['staff_id'] ?? null;

    if (!$staffId) {
        throw new Exception(
            'Login session expired. Please log in again.'
        );
    }

    $stmt = $pdo->prepare(
        "SELECT set_config('app.changed_by', :staff_id, true)"
    );

    $stmt->execute([
        ':staff_id' => (string) $staffId
    ]);
}

// ==========================================
// DETERMINE ACTION
// ==========================================
$action = $_GET['action'] ?? '';

if ($action === '' && $_SERVER['REQUEST_METHOD'] === 'GET') {
    $action = 'get';
}

try {

    // ==========================================
    // GET BORROWERS
    // ==========================================
    if ($action === 'get') {

        if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Invalid request method.'
            ]);
            exit;
        }

        // Refresh all borrower statuses
        $pdo->query("SELECT fn_refresh_all_borrower_statuses()");

        // Retrieve borrower information
        $sql = "
            SELECT
                borrower_id,
                voters_id,
                borrower_code,
                firstname,
                middlename,
                lastname,
                contactnumber,
                email,
                purok,
                street_address,
                proof_of_residency,
                standing_status,
                completed_borrowings,
                registered_at
            FROM public.borrower
            ORDER BY borrower_id DESC
        ";

        $stmt = $pdo->query($sql);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        // Retrieve borrowing history and equipment names
        $historySql = "
            SELECT
                b.borrower_id,
                b.borrowing_id,
                b.reservationdate,
                b.borrowdate,
                b.duedate,
                b.returndate,
                b.status,
                COALESCE(
                    STRING_AGG(
                        DISTINCT e.equipmentname,
                        ', ' ORDER BY e.equipmentname
                    ),
                    'No equipment recorded'
                ) AS equipment_names
            FROM public.borrowing b
            LEFT JOIN public.borrowing_item bi
                ON b.borrowing_id = bi.borrowing_id
            LEFT JOIN public.equipment e
                ON bi.equipment_id = e.equipment_id
            GROUP BY
                b.borrower_id,
                b.borrowing_id,
                b.reservationdate,
                b.borrowdate,
                b.duedate,
                b.returndate,
                b.status
            ORDER BY b.borrowdate DESC
        ";

        $historyStmt = $pdo->query($historySql);
        $historyRows = $historyStmt->fetchAll(PDO::FETCH_ASSOC);

        // Group borrowing history by borrower ID
        $historyByBorrower = [];

        foreach ($historyRows as $history) {
            $borrowerId = (string) $history['borrower_id'];

            if (!isset($historyByBorrower[$borrowerId])) {
                $historyByBorrower[$borrowerId] = [];
            }

            $historyByBorrower[$borrowerId][] = [
                'borrowingId' => $history['borrowing_id'],
                'reservationDate' => $history['reservationdate'],
                'borrowDate' => $history['borrowdate'],
                'dueDate' => $history['duedate'],
                'returnDate' => $history['returndate'],
                'status' => $history['status'],
                'equipmentNames' => $history['equipment_names']
            ];
        }

        // Combine borrower information and borrowing history
        $borrowers = [];

        foreach ($rows as $row) {
            $fullName = trim(
                $row['firstname'] . ' ' .
                ($row['middlename'] ?? '') . ' ' .
                $row['lastname']
            );

            $borrowerId = (string) $row['borrower_id'];

            $borrowers[] = [
                'key' => $borrowerId,
                'id' => $row['borrower_code'],
                'votersId' => $row['voters_id'],
                'name' => $fullName,
                'contact' => $row['contactnumber'],
                'email' => $row['email'],
                'purok' => (int) $row['purok'],
                'street' => $row['street_address'],
                'proof' => $row['proof_of_residency'],
                'status' => $row['standing_status'],
                'completed' => (int) $row['completed_borrowings'],
                'registered' => $row['registered_at'],
                'history' => $historyByBorrower[$borrowerId] ?? []
            ];
        }

        echo json_encode([
            'success' => true,
            'borrowers' => $borrowers
        ]);

        exit;
    }

    // ==========================================
    // ADD BORROWER
    // ==========================================
    elseif ($action === 'add') {

        if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Invalid request method.'
            ]);
            exit;
        }

        $data = json_decode(file_get_contents('php://input'), true);

        if (!is_array($data)) {
            throw new Exception('Invalid request data.');
        }

        $votersId = trim($data['voters_id'] ?? '');
        $firstName = trim($data['firstname'] ?? '');
        $middleName = trim($data['middlename'] ?? '');
        $lastName = trim($data['lastname'] ?? '');
        $contact = trim($data['contactnumber'] ?? '');
        $email = trim($data['email'] ?? '');
        $purok = filter_var(
            $data['purok'] ?? null,
            FILTER_VALIDATE_INT
        );
        $street = trim($data['street_address'] ?? '');

        // Validate required fields
        if (
            !ctype_digit($votersId) ||
            $votersId === '' ||
            $firstName === '' ||
            $lastName === '' ||
            $contact === '' ||
            $street === '' ||
            $purok === false ||
            $purok === null ||
            $purok < 1 ||
            $purok > 5
        ) {
            http_response_code(422);

            echo json_encode([
                'success' => false,
                'message' => 'Please provide all required borrower information.'
            ]);

            exit;
        }

        $pdo->beginTransaction();
        setAuditActor($pdo);

        // Generate a unique Borrower ID
        $codeStmt = $pdo->query("
            SELECT 'BRG-BOR-2026-' ||
                LPAD(
                    (COALESCE(MAX(borrower_id), 0) + 1)::TEXT,
                    4,
                    '0'
                ) AS borrower_code
            FROM public.borrower
        ");

        $borrowerCode = $codeStmt->fetchColumn();

        // Insert the borrower
        $sql = "
            INSERT INTO public.borrower (
                voters_id,
                borrower_code,
                firstname,
                middlename,
                lastname,
                contactnumber,
                email,
                purok,
                street_address
            )
            VALUES (
                :voters_id,
                :borrower_code,
                :firstname,
                :middlename,
                :lastname,
                :contactnumber,
                :email,
                :purok,
                :street_address
            )
            RETURNING borrower_id, borrower_code
        ";

        $stmt = $pdo->prepare($sql);

        $stmt->execute([
            ':voters_id' => (int) $votersId,
            ':borrower_code' => $borrowerCode,
            ':firstname' => $firstName,
            ':middlename' => $middleName !== '' ? $middleName : null,
            ':lastname' => $lastName,
            ':contactnumber' => $contact,
            ':email' => $email,
            ':purok' => $purok,
            ':street_address' => $street
        ]);

        $result = $stmt->fetch(PDO::FETCH_ASSOC);

        $pdo->commit();

        echo json_encode([
            'success' => true,
            'message' => 'Borrower registered successfully.',
            'borrower' => [
                'key' => (string) $result['borrower_id'],
                'id' => $result['borrower_code']
            ]
        ]);

        exit;
    }

    // ==========================================
    // UPDATE BORROWER
    // ==========================================
    elseif ($action === 'update') {

        if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Invalid request method.'
            ]);
            exit;
        }

        $data = json_decode(file_get_contents('php://input'), true);

        if (!is_array($data)) {
            throw new Exception('Invalid request data.');
        }

        $borrowerId = filter_var(
            $data['borrower_id'] ?? null,
            FILTER_VALIDATE_INT
        );

        $fullName = trim($data['name'] ?? '');
        $contact = trim($data['contactnumber'] ?? '');

        $purok = filter_var(
            $data['purok'] ?? null,
            FILTER_VALIDATE_INT
        );

        // Validate borrower information
        if (
            !$borrowerId ||
            $fullName === '' ||
            $contact === '' ||
            $purok === false ||
            $purok === null ||
            $purok < 1 ||
            $purok > 5
        ) {
            http_response_code(422);

            echo json_encode([
                'success' => false,
                'message' => 'Please provide valid borrower information.'
            ]);

            exit;
        }

        // Split full name into first, middle, and last name
        $parts = preg_split('/\s+/', $fullName);

        $firstName = array_shift($parts);
        $lastName = count($parts) > 0 ? array_pop($parts) : '';
        $middleName = implode(' ', $parts);

        if ($lastName === '') {
            http_response_code(422);

            echo json_encode([
                'success' => false,
                'message' => 'Please enter both first and last name.'
            ]);

            exit;
        }
        
        // Update borrower with activity tracking
        $pdo->beginTransaction();

        // Set the logged-in staff as the actor
        setAuditActor($pdo);

        $sql = "
            UPDATE public.borrower
            SET
                firstname = :firstname,
                middlename = :middlename,
                lastname = :lastname,
                contactnumber = :contactnumber,
                purok = :purok
            WHERE borrower_id = :borrower_id
            RETURNING borrower_id
        ";

        $stmt = $pdo->prepare($sql);

        $stmt->execute([
            ':firstname' => $firstName,
            ':middlename' => $middleName !== '' ? $middleName : null,
            ':lastname' => $lastName,
            ':contactnumber' => $contact,
            ':purok' => $purok,
            ':borrower_id' => $borrowerId
        ]);

        $result = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$result) {
            $pdo->rollBack();

            http_response_code(404);

            echo json_encode([
                'success' => false,
                'message' => 'Borrower record not found.'
            ]);

            exit;
        }

        $pdo->commit();

        echo json_encode([
            'success' => true,
            'message' => 'Borrower updated successfully.'
        ]);

        exit;
    }

    // ==========================================
    // DELETE BORROWER (ADMIN ONLY)
    // ==========================================
    elseif ($action === 'delete') {

        if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
            http_response_code(405);
            echo json_encode([
                'success' => false,
                'message' => 'Invalid request method.'
            ]);
            exit;
        }

        $role = strtolower(trim((string) (
            $_SESSION['staff']['role']
            ?? $_SESSION['role']
            ?? ''
        )));

        if ($role !== 'admin') {
            http_response_code(403);
            echo json_encode([
                'success' => false,
                'message' => 'Access restricted. Only an admin can delete a borrower.'
            ]);
            exit;
        }

        $data = json_decode(file_get_contents('php://input'), true);

        if (!is_array($data)) {
            throw new Exception('Invalid request data.');
        }

        $borrowerId = filter_var(
            $data['borrower_id'] ?? null,
            FILTER_VALIDATE_INT
        );

        if (!$borrowerId || $borrowerId <= 0) {
            http_response_code(422);
            echo json_encode([
                'success' => false,
                'message' => 'Invalid borrower ID.'
            ]);
            exit;
        }

        $pdo->beginTransaction();
        setAuditActor($pdo);

        $stmt = $pdo->prepare("
            SELECT
                out_borrower_id AS borrower_id,
                out_borrower_code AS borrower_code,
                out_firstname AS firstname,
                out_middlename AS middlename,
                out_lastname AS lastname
            FROM public.fn_delete_borrower(:borrower_id)
        ");
        $stmt->execute([':borrower_id' => $borrowerId]);
        $deleted = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$deleted) {
            $pdo->rollBack();
            http_response_code(404);
            echo json_encode([
                'success' => false,
                'message' => 'Borrower record not found.'
            ]);
            exit;
        }

        $pdo->commit();

        $deletedName = trim(
            ($deleted['firstname'] ?? '') . ' ' .
            ($deleted['middlename'] ?? '') . ' ' .
            ($deleted['lastname'] ?? '')
        );

        echo json_encode([
            'success' => true,
            'message' => 'Deleted borrower ' . ($deletedName !== '' ? $deletedName : $deleted['borrower_code']) . '.',
            'borrower_id' => (int) $deleted['borrower_id']
        ]);

        exit;
    }

    // ==========================================
    // INVALID ACTION
    // ==========================================
    else {
        http_response_code(400);

        echo json_encode([
            'success' => false,
            'message' => 'Invalid or missing action.'
        ]);

        exit;
    }

} catch (PDOException $e) {

    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    error_log('Borrowers API error: ' . $e->getMessage());

    if ($e->getCode() === '23505') {
        http_response_code(409);

        echo json_encode([
            'success' => false,
            'message' => 'This Voters ID is already registered.'
        ]);
    } elseif ($e->getCode() === '23503') {
        http_response_code(409);

        echo json_encode([
            'success' => false,
            'message' => 'Cannot delete borrower because related borrowing records exist.'
        ]);
    } else {
        http_response_code(500);

        echo json_encode([
            'success' => false,
            'message' => 'Unable to process borrower request.'
        ]);
    }

} catch (Exception $e) {

    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    http_response_code(422);

    echo json_encode([
        'success' => false,
        'message' => $e->getMessage()
    ]);
}