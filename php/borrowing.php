<?php

session_start();

header("Content-Type: application/json; charset=utf-8");

if (!isset($_SESSION["staff"])) {
    http_response_code(401);
    echo json_encode([
        "success" => false,
        "message" => "Please log in first."
    ]);
    exit;
}

require_once __DIR__ . "/db.php";

function sendJson(bool $success, string $message, array $payload = [], int $statusCode = 200): void
{
    http_response_code($statusCode);
    echo json_encode(array_merge([
        "success" => $success,
        "message" => $message
    ], $payload));
    exit;
}

function setAuditActor(PDO $pdo): void
{
    $staffId = $_SESSION["staff"]["staff_id"] ?? null;

    if (!$staffId) {
        throw new Exception("Login session expired. Please log in again.");
    }

    $stmtChangedBy = $pdo->prepare("SELECT set_config('app.changed_by', :staff_id, true)");
    $stmtChangedBy->execute([
        ":staff_id" => (string) $staffId
    ]);

    $stmtCurrentUser = $pdo->prepare("SELECT set_config('app.current_user', :staff_id, true)");
    $stmtCurrentUser->execute([
        ":staff_id" => (string) $staffId
    ]);
}

function parseDateTimeInput(string $rawValue): ?DateTime
{
    $trimmed = trim($rawValue);

    if ($trimmed === "") {
        return null;
    }

    $formats = [
        "!Y-m-d\TH:i",
        "!Y-m-d\TH:i:s",
        "!Y-m-d H:i",
        "!Y-m-d H:i:s"
    ];

    foreach ($formats as $format) {
        $parsed = DateTime::createFromFormat($format, $trimmed);
        $errors = DateTime::getLastErrors();
        $hasErrors = is_array($errors) && ($errors["warning_count"] > 0 || $errors["error_count"] > 0);

        if ($parsed instanceof DateTime && !$hasErrors) {
            return $parsed;
        }
    }

    return null;
}

function formatPgIntArray(array $values): string
{
    $integers = array_map("intval", $values);
    return "{" . implode(",", $integers) . "}";
}

function cleanPostgresError(PDOException $exception): string
{
    $rawMessage = $exception->getMessage();
    $cleaned = preg_replace('/^SQLSTATE\[[^\]]+\]:.*ERROR:\s*/s', "", $rawMessage);
    $firstLine = strtok((string) $cleaned, "\n");

    if ($firstLine === false || trim($firstLine) === "") {
        return "Database operation failed.";
    }

    return trim($firstLine);
}

$action = $_GET["action"] ?? $_POST["action"] ?? "";

if ($action === "" && $_SERVER["REQUEST_METHOD"] === "GET") {
    $action = "get";
}

try {
    if ($action === "get") {
        if ($_SERVER["REQUEST_METHOD"] !== "GET") {
            sendJson(false, "Invalid request method.", [], 405);
        }

        // refresh borrower standings so eligibility matches active overdue transactions.
        $pdo->query("SELECT public.fn_refresh_all_borrower_statuses()");

        $borrowingId = isset($_GET["borrowing_id"]) && $_GET["borrowing_id"] !== ""
            ? (int) $_GET["borrowing_id"]
            : null;
        $borrowerId = isset($_GET["borrower_id"]) && $_GET["borrower_id"] !== ""
            ? (int) $_GET["borrower_id"]
            : null;
        $statusFilter = isset($_GET["status"]) && trim((string) $_GET["status"]) !== ""
            ? trim((string) $_GET["status"])
            : null;
        $limit = isset($_GET["limit"]) ? max(1, min(200, (int) $_GET["limit"])) : 100;
        $offset = isset($_GET["offset"]) ? max(0, (int) $_GET["offset"]) : 0;

        // read borrowing records via the PostgreSQL stored function public.fn_get_borrowings().
        $stmt = $pdo->prepare("
            SELECT *
            FROM public.fn_get_borrowings(
                :borrowing_id,
                :borrower_id,
                NULL,
                :status,
                NULL,
                NULL,
                :limit,
                :offset
            )
        ");

        $stmt->bindValue(":borrowing_id", $borrowingId, $borrowingId === null ? PDO::PARAM_NULL : PDO::PARAM_INT);
        $stmt->bindValue(":borrower_id", $borrowerId, $borrowerId === null ? PDO::PARAM_NULL : PDO::PARAM_INT);
        $stmt->bindValue(":status", $statusFilter, $statusFilter === null ? PDO::PARAM_NULL : PDO::PARAM_STR);
        $stmt->bindValue(":limit", $limit, PDO::PARAM_INT);
        $stmt->bindValue(":offset", $offset, PDO::PARAM_INT);
        $stmt->execute();

        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $archivedBorrowingIds = [];
        $borrowingIds = [];

        foreach ($rows as $row) {
            $borrowingIds[] = (int) $row["out_borrowing_id"];
        }

        if ($borrowingIds) {
            $archivedStmt = $pdo->prepare("
                SELECT borrowing_id
                FROM public.fn_get_archived_borrowing_ids(
                    CAST(:borrowing_ids AS integer[])
                )
            ");
            $archivedStmt->execute([
                ":borrowing_ids" => formatPgIntArray($borrowingIds)
            ]);

            foreach ($archivedStmt->fetchAll(PDO::FETCH_COLUMN) as $archivedId) {
                $archivedBorrowingIds[(int) $archivedId] = true;
            }
        }

        // Load registered borrowers with ongoing count for the New Borrowing modal and purok lookup.
        $borrowerStmt = $pdo->query("
            SELECT
                br.borrower_id,
                br.borrower_code,
                br.firstname,
                br.middlename,
                br.lastname,
                br.contactnumber,
                br.purok,
                br.street_address,
                br.standing_status,
                COUNT(b.borrowing_id) FILTER (
                    WHERE b.returndate IS NULL
                      AND LOWER(b.status::text) IN ('reserved', 'borrowed')
                ) AS ongoing_count
            FROM public.borrower AS br
            LEFT JOIN public.borrowing AS b
                ON b.borrower_id = br.borrower_id
            GROUP BY
                br.borrower_id,
                br.borrower_code,
                br.firstname,
                br.middlename,
                br.lastname,
                br.contactnumber,
                br.purok,
                br.street_address,
                br.standing_status
            ORDER BY br.lastname ASC, br.firstname ASC
        ");

        $borrowers = [];
        $purokByBorrowerId = [];

        foreach ($borrowerStmt->fetchAll(PDO::FETCH_ASSOC) as $borrowerRow) {
            $borrowerIdKey = (int) $borrowerRow["borrower_id"];
            $borrowerPurok = (int) $borrowerRow["purok"];
            $purokByBorrowerId[$borrowerIdKey] = $borrowerPurok;

            $fullName = trim(
                ($borrowerRow["firstname"] ?? "") . " " .
                ($borrowerRow["middlename"] ?? "") . " " .
                ($borrowerRow["lastname"] ?? "")
            );

            $borrowers[] = [
                "borrowerId" => $borrowerIdKey,
                "borrowerCode" => (string) ($borrowerRow["borrower_code"] ?? ""),
                "name" => preg_replace('/\s+/', " ", $fullName),
                "contact" => (string) ($borrowerRow["contactnumber"] ?? ""),
                "purok" => $borrowerPurok,
                "streetAddress" => (string) ($borrowerRow["street_address"] ?? ""),
                "standingStatus" => (string) ($borrowerRow["standing_status"] ?? "Good Standing"),
                "ongoingCount" => (int) ($borrowerRow["ongoing_count"] ?? 0)
            ];
        }

        $borrowings = [];

        foreach ($rows as $row) {
            $items = json_decode((string) ($row["out_items"] ?? "[]"), true);

            if (!is_array($items)) {
                $items = [];
            }

            $borrowerFullName = trim(
                ($row["out_borrower_firstname"] ?? "") . " " .
                ($row["out_borrower_middlename"] ?? "") . " " .
                ($row["out_borrower_lastname"] ?? "")
            );
            $staffFullName = trim(
                ($row["out_staff_firstname"] ?? "") . " " .
                ($row["out_staff_lastname"] ?? "")
            );
            $rowBorrowerId = (int) $row["out_borrower_id"];
            $rowBorrowingId = (int) $row["out_borrowing_id"];

            $borrowings[] = [
                "borrowingId" => $rowBorrowingId,
                "status" => isset($archivedBorrowingIds[$rowBorrowingId])
                    ? "Archived"
                    : (string) $row["out_status"],
                "purpose" => (string) ($row["out_purpose"] ?? ""),
                "notes" => $row["out_notes"] ?? "",
                "reservationDate" => $row["out_reservationdate"],
                "borrowDate" => $row["out_borrowdate"],
                "dueDate" => $row["out_duedate"],
                "returnDate" => $row["out_returndate"],
                "borrowerId" => $rowBorrowerId,
                "borrowerCode" => (string) ($row["out_borrower_code"] ?? ""),
                "borrowerPurok" => $purokByBorrowerId[$rowBorrowerId] ?? null,
                "borrowerName" => preg_replace('/\s+/', " ", $borrowerFullName),
                "borrowerContact" => (string) ($row["out_borrower_contact"] ?? ""),
                "borrowerStatus" => (string) ($row["out_borrower_status"] ?? ""),
                "staffId" => (int) $row["out_staff_id"],
                "staffName" => preg_replace('/\s+/', " ", $staffFullName),
                "staffRole" => (string) ($row["out_staff_role"] ?? ""),
                "items" => $items
            ];
        }

        // Load live equipment inventory via public.equipment_get_list().
        $equipStmt = $pdo->query("
            SELECT
                equipment_id,
                category_id,
                categoryname,
                equipmentname,
                description,
                quantity,
                status
            FROM public.equipment_get_list()
            ORDER BY equipmentname ASC
        ");

        $equipment = [];

        foreach ($equipStmt->fetchAll(PDO::FETCH_ASSOC) as $equipRow) {
            $equipment[] = [
                "equipmentId" => (int) $equipRow["equipment_id"],
                "categoryId" => (int) $equipRow["category_id"],
                "categoryName" => (string) ($equipRow["categoryname"] ?? ""),
                "equipmentName" => (string) ($equipRow["equipmentname"] ?? ""),
                "description" => (string) ($equipRow["description"] ?? ""),
                "quantity" => (int) ($equipRow["quantity"] ?? 0),
                "status" => (string) ($equipRow["status"] ?? "Available")
            ];
        }

        sendJson(true, "Borrowing records retrieved successfully.", [
            "borrowings" => $borrowings,
            "borrowers" => $borrowers,
            "equipment" => $equipment
        ]);
    }

    if ($action === "create" || $action === "add") {
        if ($_SERVER["REQUEST_METHOD"] !== "POST") {
            sendJson(false, "Invalid request method.", [], 405);
        }

        $data = json_decode((string) file_get_contents("php://input"), true);

        if (!is_array($data)) {
            sendJson(false, "Invalid JSON payload.", [], 422);
        }

        $borrowerId = filter_var($data["borrower_id"] ?? null, FILTER_VALIDATE_INT);
        $staffId = filter_var($_SESSION["staff"]["staff_id"] ?? null, FILTER_VALIDATE_INT);
        $borrowDate = parseDateTimeInput((string) ($data["borrowdate"] ?? ""));
        $dueDate = parseDateTimeInput((string) ($data["duedate"] ?? ""));
        $reservationDateRaw = (string) ($data["reservationdate"] ?? "");
        $reservationDate = $reservationDateRaw !== ""
            ? parseDateTimeInput($reservationDateRaw)
            : $borrowDate;
        $purpose = trim((string) ($data["purpose"] ?? ""));
        $notes = trim((string) ($data["notes"] ?? ""));
        $rawItems = $data["items"] ?? [];

        if (!$borrowerId || $borrowerId < 1) {
            sendJson(false, "Please select a valid registered borrower.", [], 422);
        }

        if (!$staffId || $staffId < 1) {
            sendJson(false, "Invalid staff session. Please log in again.", [], 401);
        }

        if (!$borrowDate || !$dueDate || !$reservationDate) {
            sendJson(false, "Please enter valid borrowing and expected return dates.", [], 422);
        }

        if ($dueDate <= $borrowDate) {
            sendJson(false, "Expected return date must be later than the borrowing date.", [], 422);
        }

        if ($purpose === "") {
            sendJson(false, "Please specify the purpose of the borrowing request.", [], 422);
        }

        if (!is_array($rawItems) || count($rawItems) === 0) {
            sendJson(false, "Please select at least one equipment item.", [], 422);
        }

        // nerge duplicate equipment IDs so composite key (borrowing_id, equipment_id) stays unique.
        $mergedItems = [];

        foreach ($rawItems as $item) {
            $equipmentId = filter_var($item["equipment_id"] ?? null, FILTER_VALIDATE_INT);
            $quantity = filter_var($item["quantity"] ?? null, FILTER_VALIDATE_INT);

            if (!$equipmentId || $equipmentId < 1 || !$quantity || $quantity < 1) {
                sendJson(false, "Each equipment item must have a valid selection and quantity greater than 0.", [], 422);
            }

            if (!isset($mergedItems[$equipmentId])) {
                $mergedItems[$equipmentId] = 0;
            }

            $mergedItems[$equipmentId] += (int) $quantity;
        }

        $equipmentIds = array_keys($mergedItems);
        $quantities = array_values($mergedItems);

        $pdo->beginTransaction();
        setAuditActor($pdo);

        // Store borrowing and deduct equipment stock via public.fn_create_borrowing().
        $stmt = $pdo->prepare("
            SELECT *
            FROM public.fn_create_borrowing(
                :borrower_id,
                :staff_id,
                :reservationdate,
                :borrowdate,
                :duedate,
                :purpose,
                :notes,
                :equipment_ids::integer[],
                :quantities::integer[]
            )
        ");

        $stmt->execute([
            ":borrower_id" => (int) $borrowerId,
            ":staff_id" => (int) $staffId,
            ":reservationdate" => $reservationDate->format("Y-m-d H:i:s"),
            ":borrowdate" => $borrowDate->format("Y-m-d H:i:s"),
            ":duedate" => $dueDate->format("Y-m-d H:i:s"),
            ":purpose" => $purpose,
            ":notes" => $notes === "" ? null : $notes,
            ":equipment_ids" => formatPgIntArray($equipmentIds),
            ":quantities" => formatPgIntArray($quantities)
        ]);

        $created = $stmt->fetch(PDO::FETCH_ASSOC);
        $pdo->commit();

        sendJson(true, "Borrowing transaction created successfully.", [
            "borrowing" => $created
        ], 201);
    }

    if ($action === "update" || $action === "update_borrowing") {
        if ($_SERVER["REQUEST_METHOD"] !== "POST") {
            sendJson(false, "Invalid request method.", [], 405);
        }

        $data = json_decode((string) file_get_contents("php://input"), true);

        if (!is_array($data)) {
            sendJson(false, "Invalid JSON payload.", [], 422);
        }

        $borrowingId = filter_var($data["borrowing_id"] ?? null, FILTER_VALIDATE_INT);
        $dueDate = parseDateTimeInput((string) ($data["duedate"] ?? ""));
        $notes = trim((string) ($data["notes"] ?? ""));
        $requestedStatus = trim((string) ($data["status"] ?? ""));

        if (!$borrowingId || $borrowingId < 1) {
            sendJson(false, "Invalid borrowing ID.", [], 422);
        }

        if (!$dueDate) {
            sendJson(false, "Please enter a valid expected return date.", [], 422);
        }

        if ($requestedStatus !== "" && !in_array($requestedStatus, ["Borrowed", "Cancelled"], true)) {
            sendJson(false, "Status can only be changed to Borrowed or Cancelled.", [], 422);
        }

        $pdo->beginTransaction();
        setAuditActor($pdo);

        $stmt = $pdo->prepare("
            SELECT
                out_status::text AS status,
                out_borrowdate AS borrowdate,
                out_returndate AS returndate
            FROM public.fn_get_borrowings(
                :borrowing_id,
                NULL,
                NULL,
                NULL,
                NULL,
                NULL,
                1,
                0
            )
        ");
        $stmt->execute([":borrowing_id" => $borrowingId]);
        $currentRecord = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$currentRecord) {
            $pdo->rollBack();
            sendJson(false, "Borrowing record not found.", [], 404);
        }

        $currentStatus = strtolower(trim((string) $currentRecord["status"]));

        if (
            !in_array($currentStatus, ["reserved", "borrowed"], true)
            || $currentRecord["returndate"] !== null
        ) {
            $pdo->rollBack();
            sendJson(false, "Only active Reserved or Borrowed transactions can be updated.", [], 409);
        }

        $borrowDate = parseDateTimeInput((string) $currentRecord["borrowdate"]);

        if (!$borrowDate || $dueDate <= $borrowDate) {
            $pdo->rollBack();
            sendJson(false, "Expected return date must be later than the borrowing date.", [], 422);
        }

        if ($requestedStatus !== "" && $currentStatus !== "reserved") {
            $pdo->rollBack();
            sendJson(false, "Only Reserved transactions can be changed to Borrowed or Cancelled.", [], 409);
        }

        $stmt = $pdo->prepare("
            SELECT public.fn_update_borrowing(
                :borrowing_id,
                CAST(:duedate AS timestamp without time zone),
                CAST(:notes AS text),
                CAST(:status AS text)
            )
        ");
        $stmt->execute([
            ":borrowing_id" => $borrowingId,
            ":duedate" => $dueDate->format("Y-m-d H:i:s"),
            ":notes" => $notes === "" ? null : $notes,
            ":status" => $requestedStatus === "" ? null : $requestedStatus
        ]);

        if ($stmt->fetchColumn() === false) {
            $pdo->rollBack();
            sendJson(false, "Borrowing transaction could not be updated. Refresh and try again.", [], 409);
        }

        $pdo->commit();

        sendJson(true, "Borrowing transaction updated successfully.", [
            "borrowing_id" => $borrowingId
        ]);
    }

    if ($action === "archive") {
        if ($_SERVER["REQUEST_METHOD"] !== "POST") {
            sendJson(false, "Invalid request method.", [], 405);
        }

        $data = json_decode((string) file_get_contents("php://input"), true);

        if (!is_array($data)) {
            sendJson(false, "Invalid JSON payload.", [], 422);
        }

        $borrowingId = filter_var($data["borrowing_id"] ?? null, FILTER_VALIDATE_INT);

        if (!$borrowingId || $borrowingId < 1) {
            sendJson(false, "Invalid borrowing ID.", [], 422);
        }

        $pdo->beginTransaction();
        setAuditActor($pdo);

        $stmt = $pdo->prepare("
            SELECT
                out_status::text AS status,
                out_returndate AS returndate
            FROM public.fn_get_borrowings(
                :borrowing_id,
                NULL,
                NULL,
                NULL,
                NULL,
                NULL,
                1,
                0
            )
        ");
        $stmt->execute([":borrowing_id" => $borrowingId]);
        $currentRecord = $stmt->fetch(PDO::FETCH_ASSOC);

        if (!$currentRecord) {
            $pdo->rollBack();
            sendJson(false, "Borrowing record not found.", [], 404);
        }

        $currentStatus = strtolower(trim((string) $currentRecord["status"]));
        $isCancelled = in_array($currentStatus, ["cancelled", "canceled"], true);
        $isReturned = $currentRecord["returndate"] !== null || $currentStatus === "returned";

        if ($currentStatus === "archived") {
            $pdo->rollBack();
            sendJson(false, "This borrowing transaction is already archived.", [], 409);
        }

        if ($currentStatus === "reserved" || (!$isReturned && !$isCancelled)) {
            $pdo->rollBack();
            sendJson(false, "This transaction cannot be archived yet. Update its status and confirm it has been returned.", [], 409);
        }

        $stmt = $pdo->prepare("
            SELECT public.fn_archive_borrowing(:borrowing_id)
        ");
        $stmt->execute([":borrowing_id" => $borrowingId]);

        if ($stmt->fetchColumn() === false) {
            $pdo->rollBack();
            sendJson(false, "Borrowing transaction could not be archived. Refresh and try again.", [], 409);
        }

        $pdo->commit();

        sendJson(true, "Borrowing transaction archived successfully.", [
            "borrowing_id" => $borrowingId
        ]);
    }

    sendJson(false, "Invalid or missing action parameter.", [], 400);
} catch (PDOException $exception) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    error_log("BorrowHub borrowing API error: " . $exception->getMessage());

    if ($exception->getCode() === "42501") {
        sendJson(
            false,
            "Database permission error: the staff account is not permitted to perform this borrowing operation. Ask the database owner to review the borrowing table permissions.",
            [],
            403
        );
    }

    sendJson(false, cleanPostgresError($exception), [], 400);
} catch (Exception $exception) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }

    error_log("BorrowHub borrowing API error: " . $exception->getMessage());
    sendJson(false, $exception->getMessage(), [], 500);
}
