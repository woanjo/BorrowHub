<?php

header('Content-Type: application/json; charset=utf-8');

if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

require_once __DIR__ . '/db.php';

function setAuditActor(PDO $pdo): void
{
    $staffId =$_SESSION['staff']['staff_id'] ?? '';

    $stmt =$pdo->prepare(
        "SELECT set_config('app.changed_by', :staff_id, true)"
    );

    $stmt->execute([
        ':staff_id' => (string)$staffId
    ]);
}

$action = $_GET['action'] ?? $_POST['action'] ?? '';

try {
    switch ($action) {
        // 1. READ — calls public.equipment_get_list()
        case 'get':
            $stmt =$pdo->query("
                SELECT
                    equipment_id,
                    category_id,
                    categoryname,
                    equipmentname,
                    description,
                    quantity,
                    status
                FROM public.equipment_get_list()
            ");
            $equipment =$stmt->fetchAll();

            $catStmt =$pdo->query("
                SELECT category_id, categoryname
                FROM public.equipment_category
                ORDER BY categoryname ASC
            ");
            $categories =$catStmt->fetchAll();

            echo json_encode([
                'success'    => true,
                'equipment'  => $equipment,
                'categories' => $categories
            ]);
            break;

        // 2. CREATE — calls public.equipment_add()
        case 'add':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
                exit;
            }

            $categoryId    = isset($_POST['category_id']) ? (int)$_POST['category_id'] : null;
            $equipmentName = trim($_POST['equipmentname'] ?? '');$description   = trim($_POST['description'] ?? '');$quantity      = isset($_POST['quantity']) ? (int)$_POST['quantity'] : null;
            $status        = trim($_POST['status'] ?? 'Available');

            $pdo->beginTransaction();

            setAuditActor($pdo);

            $stmt =$pdo->prepare("
                CALL public.equipment_add(
                    :category_id,
                    :equipmentname,
                    :description,
                    :quantity,
                    :status,
                    NULL
                )
            ");

            $stmt->execute([
                ':category_id'   => $categoryId,
                ':equipmentname' => $equipmentName,
                ':description'   => $description === '' ? null : $description,
                ':quantity'      => $quantity,
                ':status'        => $status
            ]);

            $result =$stmt->fetch();

            $pdo->commit();

            echo json_encode([
                'success'          => true,
                'new_equipment_id' => $result['p_new_equipment_id'] ?? null,
                'message'          => 'Equipment added successfully.'
            ]);
            break;

        // 3. UPDATE — calls public.equipment_update()
        case 'update':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
                exit;
            }

            $equipmentId   = isset($_POST['equipment_id']) ? (int)$_POST['equipment_id'] : null;
            $categoryId    = isset($_POST['category_id']) && $_POST['category_id'] !== '' ? (int)$_POST['category_id'] : null;
            $equipmentName = isset($_POST['equipmentname']) ? trim($_POST['equipmentname']) : null;
            $description   = isset($_POST['description']) ? trim($_POST['description']) : null;
            $quantity      = isset($_POST['quantity']) && $_POST['quantity'] !== '' ? (int)$_POST['quantity'] : null;
            $status        = isset($_POST['status']) && $_POST['status'] !== '' ? trim($_POST['status']) : null;

            $pdo->beginTransaction();

            setAuditActor($pdo);

            $stmt =$pdo->prepare("
                CALL public.equipment_update(
                    :equipment_id,
                    :category_id,
                    :equipmentname,
                    :description,
                    :quantity,
                    :status
                )
            ");
            $stmt->execute([
                ':equipment_id'  => $equipmentId,
                ':category_id'   => $categoryId,
                ':equipmentname' => $equipmentName,
                ':description'   => $description,
                ':quantity'      => $quantity,
                ':status'        => $status
            ]);

            $pdo->commit();

            echo json_encode([
                'success' => true,
                'message' => 'Equipment updated successfully.'
            ]);
            break;

        // 4. ARCHIVE — calls public.equipment_archive()
        case 'archive':
            if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
                http_response_code(405);
                echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
                exit;
            }

            $userRole = strtolower($_SESSION['staff']['role'] ?? '');
            if ($userRole !== 'admin') {
                http_response_code(403);
                echo json_encode([
                    'success' => false,
                    'message' => 'Access denied. Only admin can archive equipment.'
                ]);
                exit;
            }

            $equipmentId = isset($_POST['equipment_id']) ? (int)$_POST['equipment_id'] : null;

            $pdo->beginTransaction();

            setAuditActor($pdo);

            $stmt =$pdo->prepare("CALL public.equipment_archive (:equipment_id)");
            $stmt->execute([':equipment_id' =>$equipmentId]);

            $pdo->commit();

            echo json_encode([
                'success' => true,
                'message' => 'Equipment archived successfully.'
            ]);
            break;

        default:
            http_response_code(400);
            echo json_encode([
                'success' => false,
                'message' => 'Invalid or missing action parameter.'
            ]);
            break;
    }
} catch (PDOException $e) {
    if ($pdo->inTransaction()) {$pdo->rollBack();
    }

    http_response_code(400);
    $cleanMessage = preg_replace('/^SQLSTATE\[[^\]]+\]:.*ERROR:\s*/s', '', $e->getMessage());
    $cleanMessage = strtok($cleanMessage, "\n");

    echo json_encode([
        'success' => false,
        'message' => $cleanMessage
    ]);
}