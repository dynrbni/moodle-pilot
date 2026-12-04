<?php
// Run this CLI fixture in the local Moodle Docker container.
define('CLI_SCRIPT', true);
require('/var/www/html/config.php');

if (!in_array($CFG->wwwroot, ['http://localhost:8000', 'http://127.0.0.1:8000'], true)) {
    exit("A loopback Moodle sandbox on port 8000 is required.\n");
}

$phpunit = getenv('MOODLEPILOT_PHPUNIT_PHAR');
if ($phpunit !== false) {
    require_once($phpunit);
}
if (!class_exists(\PHPUnit\Framework\TestCase::class)) {
    exit("Moodle's PHPUnit dependency or MOODLEPILOT_PHPUNIT_PHAR is required.\n");
}
require_once($CFG->libdir . '/testing/generator/lib.php');
require_once($CFG->dirroot . '/mod/quiz/locallib.php');
\core\session\manager::set_user(get_admin());

function fixture_pdf(): string {
    $objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 700] /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 700] /Resources << /Font << /F1 5 0 R >> >> /Contents 7 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    foreach (['Fixture reading: semaphore on page one', 'Fixture reading: semaphore on page two'] as $line) {
        $stream = "BT /F1 19 Tf 55 630 Td ($line) Tj ET";
        $objects[] = '<< /Length ' . strlen($stream) . " >>\nstream\n$stream\nendstream";
    }
    $pdf = "%PDF-1.4\n";
    $offsets = [];
    foreach ($objects as $index => $object) {
        $offsets[] = strlen($pdf);
        $pdf .= ($index + 1) . " 0 obj\n$object\nendobj\n";
    }
    $xref = strlen($pdf);
    $pdf .= "xref\n0 8\n0000000000 65535 f \n";
    foreach ($offsets as $offset) {
        $pdf .= sprintf("%010d 00000 n \n", $offset);
    }
    return $pdf . "trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n$xref\n%%EOF\n";
}

function fixture_office(array $parts): string {
    $path = tempnam(sys_get_temp_dir(), 'moodlepilot-office-');
    try {
        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::OVERWRITE) !== true) {
            throw new RuntimeException('Could not open synthetic Office archive');
        }
        foreach ($parts as $name => $contents) {
            $zip->addFromString($name, $contents);
        }
        $zip->close();
        return file_get_contents($path);
    } finally {
        unlink($path);
    }
}

function fixture_resource(testing_data_generator $generator, stdClass $course, string $filename, string $content, string $name): stdClass {
    $draft = file_get_unused_draft_itemid();
    get_file_storage()->create_file_from_string([
        'contextid' => context_user::instance(get_admin()->id)->id,
        'component' => 'user', 'filearea' => 'draft', 'itemid' => $draft,
        'filepath' => '/', 'filename' => $filename,
    ], $content);
    return $generator->create_module('resource', ['course' => $course->id, 'name' => $name, 'files' => $draft]);
}

$generator = new testing_data_generator();
$suffix = bin2hex(random_bytes(5));
$password = 'Nb!7' . bin2hex(random_bytes(16));
$user = $generator->create_user([
    'username' => 'moodlepilot-fixture-' . $suffix,
    'firstname' => 'MoodlePilot',
    'lastname' => 'Fixture',
    'password' => $password,
]);
$course = $generator->create_course([
    'fullname' => 'MoodlePilot fixtures ' . $suffix,
    'shortname' => 'MP-' . $suffix,
    'enablecompletion' => 1,
]);
$generator->enrol_user($user->id, $course->id, 'student');

$resource = fixture_resource($generator, $course, 'fixture-reading.pdf', fixture_pdf(), 'Fixture PDF');
$word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
$excel = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
$slides = 'http://schemas.openxmlformats.org/presentationml/2006/main';
$drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main';
$rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
$package = 'http://schemas.openxmlformats.org/package/2006/relationships';

fixture_resource($generator, $course, 'fixture.docx', fixture_office([
    '[Content_Types].xml' => '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels' => '<Relationships xmlns="' . $package . '"><Relationship Id="main" Type="' . $rel . '/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml' => '<w:document xmlns:w="' . $word . '"><w:body><w:p><w:r><w:t>Synthetic Word document</w:t></w:r></w:p></w:body></w:document>',
]), 'Fixture Word');

fixture_resource($generator, $course, 'fixture.xlsx', fixture_office([
    'xl/workbook.xml' => '<workbook xmlns="' . $excel . '" xmlns:r="' . $rel . '"><sheets><sheet name="Readings" sheetId="1" r:id="sheet1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels' => '<Relationships xmlns="' . $package . '"><Relationship Id="sheet1" Type="' . $rel . '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml' => '<worksheet xmlns="' . $excel . '"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Synthetic cell</t></is></c><c r="B1"><f>1+2</f><v>3</v></c></row></sheetData></worksheet>',
]), 'Fixture Spreadsheet');

fixture_resource($generator, $course, 'fixture.pptx', fixture_office([
    'ppt/presentation.xml' => '<p:presentation xmlns:p="' . $slides . '" xmlns:r="' . $rel . '"><p:sldIdLst><p:sldId id="256" r:id="slide1"/></p:sldIdLst></p:presentation>',
    'ppt/_rels/presentation.xml.rels' => '<Relationships xmlns="' . $package . '"><Relationship Id="slide1" Type="' . $rel . '/slide" Target="slides/slide1.xml"/></Relationships>',
    'ppt/slides/slide1.xml' => '<p:sld xmlns:p="' . $slides . '" xmlns:a="' . $drawing . '"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Synthetic first slide</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
]), 'Fixture Slides');

$page = $generator->create_module('page', [
    'course' => $course->id, 'name' => 'Fixture Page',
    'content' => '<h3>Synthetic educational content</h3><p>Use \(x^2\) here.</p><script>throw 42</script>',
    'contentformat' => FORMAT_HTML,
]);
$book = $generator->create_module('book', ['course' => $course->id, 'name' => 'Fixture Book']);
$bookgenerator = $generator->get_plugin_generator('mod_book');
$bookgenerator->create_chapter(['bookid' => $book->id, 'title' => 'Reading chapter', 'content' => '<p>Synthetic book content</p>']);
$bookgenerator->create_chapter(['bookid' => $book->id, 'title' => 'Reading subchapter', 'pagenum' => 2, 'subchapter' => 1, 'content' => '<p>Synthetic subchapter content</p>']);

$questiongenerator = $generator->get_plugin_generator('core_question');
$category = $questiongenerator->create_question_category(['contextid' => context_course::instance($course->id)->id]);
$quiz = $generator->create_module('quiz', [
    'course' => $course->id, 'name' => 'Fixture Manual Quiz', 'timelimit' => 900,
    'navmethod' => 'free', 'questionsperpage' => 4, 'attempts' => 2,
]);
$questions = [];
foreach ([
    ['multichoice', 'one_of_four', 'Single answer'], ['multichoice', 'two_of_four', 'Multiple answers'],
    ['truefalse', null, 'True or false'], ['shortanswer', null, 'Short answer'],
    ['numerical', null, 'Numerical'], ['match', null, 'Matching'], ['essay', null, 'Essay'],
] as $index => [$type, $example, $name]) {
    $overrides = ['category' => $category->id, 'name' => $name];
    if ($type === 'essay') {
        $overrides += ['responseformat' => 'plain', 'attachments' => 1, 'attachmentsrequired' => 0, 'filetypeslist' => '.txt'];
    }
    if ($index === 0) {
        $overrides['questiontext'] = [
            'text' => '<p>Synthetic diagram question \(x^2\)</p><img src="@@PLUGINFILE@@/fixture.png" alt="Synthetic diagram">'
                . '<table><caption>Synthetic measurements</caption><tbody><tr><th>Length</th><td><strong>2</strong></td></tr></tbody></table>',
            'format' => FORMAT_HTML,
        ];
    }
    $question = $questiongenerator->create_question($type, $example, $overrides);
    if ($index === 0) {
        get_file_storage()->create_file_from_string([
            'contextid' => $category->contextid, 'component' => 'question', 'filearea' => 'questiontext',
            'itemid' => $question->id, 'filepath' => '/', 'filename' => 'fixture.png',
        ], base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kvioAAAAASUVORK5CYII=', true));
    }
    $questions[] = $question;
    quiz_add_quiz_question($question->id, $quiz, intdiv($index, 4) + 1);
}

\mod_quiz\quiz_settings::create($quiz->id)->get_grade_calculator()->recompute_quiz_sumgrades();
$DB->set_field('quiz', 'reviewattempt', 0x01110, ['id' => $quiz->id]);
$single = $generator->create_module('quiz', [
    'course' => $course->id, 'name' => 'Fixture Single Page Quiz', 'navmethod' => 'free',
    'questionsperpage' => 0, 'attempts' => 1, 'grade' => 100,
]);
foreach (array_slice($questions, 0, 4) as $question) {
    quiz_add_quiz_question($question->id, $single, 1);
}
\mod_quiz\quiz_settings::create($single->id)->get_grade_calculator()->recompute_quiz_sumgrades();
$DB->set_field('quiz', 'reviewattempt', 0x10000, ['id' => $single->id]);
$sequential = $generator->create_module('quiz', [
    'course' => $course->id, 'name' => 'Fixture Sequential Quiz', 'navmethod' => 'seq',
    'questionsperpage' => 1, 'attempts' => 1, 'grade' => 0,
]);
foreach (array_slice($questions, 2, 3) as $index => $question) {
    quiz_add_quiz_question($question->id, $sequential, $index + 1);
}
\mod_quiz\quiz_settings::create($sequential->id)->get_grade_calculator()->recompute_quiz_sumgrades();
$windowed = $generator->create_module('quiz', [
    'course' => $course->id, 'name' => 'Windowed Lab Exam', 'browsersecurity' => '-',
    'navmethod' => 'free', 'timelimit' => 900, 'questionsperpage' => 1, 'attempts' => 2,
]);
quiz_add_quiz_question($questions[3]->id, $windowed, 1);
quiz_add_quiz_question($questions[2]->id, $windowed, 2);
$blanks = $questiongenerator->create_question('gapselect', 'missingchoiceno', ['category' => $category->id]);
quiz_add_quiz_question($blanks->id, $windowed, 3);
\mod_quiz\quiz_settings::create($windowed->id)->get_grade_calculator()->recompute_quiz_sumgrades();
$practice = $generator->create_module('quiz', [
    'course' => $course->id, 'name' => 'MoodlePilot AI Practice: Fixture',
    'browsersecurity' => '-', 'navmethod' => 'free', 'grade' => 0, 'attempts' => 0,
    'questionsperpage' => 2,
]);
foreach (array_slice($questions, 1, 6) as $index => $question) {
    quiz_add_quiz_question($question->id, $practice, intdiv($index, 2) + 1);
}
\mod_quiz\quiz_settings::create($practice->id)->get_grade_calculator()->recompute_quiz_sumgrades();

$richessay = $questiongenerator->create_question('essay', null, [
    'category' => $category->id, 'name' => 'Rich essay', 'responseformat' => 'editor',
    'questiontext' => ['text' => '<p>Why do seasons change?</p>', 'format' => FORMAT_HTML],
]);
$essayquiz = $generator->create_module('quiz', [
    'course' => $course->id, 'name' => 'Fixture Rich Essay Quiz', 'browsersecurity' => '-',
    'navmethod' => 'free', 'attempts' => 1,
]);
quiz_add_quiz_question($richessay->id, $essayquiz, 1);
\mod_quiz\quiz_settings::create($essayquiz->id)->get_grade_calculator()->recompute_quiz_sumgrades();
$DB->set_field('quiz', 'reviewattempt', 0x11110, ['id' => $essayquiz->id]);

$expiredquiz = $generator->create_module('quiz', [
    'course' => $course->id, 'name' => 'Fixture Expired Quiz', 'browsersecurity' => '-',
    'navmethod' => 'free', 'attempts' => 1, 'timelimit' => 60, 'overduehandling' => 'autosubmit',
]);
quiz_add_quiz_question($richessay->id, $expiredquiz, 1);
$expiredsettings = \mod_quiz\quiz_settings::create($expiredquiz->id, $user->id);
$expiredsettings->get_grade_calculator()->recompute_quiz_sumgrades();
$DB->set_field('quiz', 'reviewattempt', 0x11110, ['id' => $expiredquiz->id]);
$started = time() - 300;
$usage = question_engine::make_questions_usage_by_activity('mod_quiz', $expiredsettings->get_context());
$usage->set_preferred_behaviour($expiredsettings->get_quiz()->preferredbehaviour);
$expiredattempt = quiz_create_attempt($expiredsettings, 1, null, $started, false, $user->id);
$expiredattempt = quiz_start_new_attempt($expiredsettings, $usage, $expiredattempt, 1, $started);
quiz_attempt_save_started($expiredsettings, $usage, $expiredattempt);

$cloudquiz = $generator->create_module('quiz', [
    'course' => $course->id, 'name' => 'Fixture Managed AI Quiz',
    'browsersecurity' => '-', 'navmethod' => 'free', 'grade' => 0, 'attempts' => 1,
]);
$cloudchoice = $questiongenerator->create_question('multichoice', 'one_of_four', [
    'category' => $category->id, 'shuffleanswers' => 0,
    'questiontext' => ['text' => '<p>Which planet is closest to the Sun?</p>', 'format' => FORMAT_HTML],
    'answer' => array_map(fn($planet) => ['text' => $planet, 'format' => FORMAT_PLAIN],
        ['Venus', 'Earth', 'Mercury', 'Mars', '']),
]);
quiz_add_quiz_question($richessay->id, $cloudquiz, 1);
quiz_add_quiz_question($cloudchoice->id, $cloudquiz, 1);
\mod_quiz\quiz_settings::create($cloudquiz->id)->get_grade_calculator()->recompute_quiz_sumgrades();

$securepractice = $generator->create_module('quiz', [
    'course' => $course->id, 'name' => 'Fixture Secure AI Practice', 'browsersecurity' => 'securewindow',
    'navmethod' => 'free', 'grade' => 0, 'attempts' => 0,
]);
$imagequestion = $questiongenerator->create_question('multichoice', 'one_of_four', [
    'category' => $category->id, 'name' => 'Synthetic color recognition', 'shuffleanswers' => 0,
    'questiontext' => [
        'text' => '<p>Which color is the square in the image?</p><img src="@@PLUGINFILE@@/square.png" alt="Colored square">',
        'format' => FORMAT_HTML,
    ],
    'answer' => array_map(fn($color) => ['text' => $color, 'format' => FORMAT_PLAIN], ['Red', 'Blue', 'Green', 'Yellow', '']),
]);
get_file_storage()->create_file_from_string([
    'contextid' => $category->contextid, 'component' => 'question', 'filearea' => 'questiontext',
    'itemid' => $imagequestion->id, 'filepath' => '/', 'filename' => 'square.png',
], base64_decode('iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAIAAAADnC86AAAAL0lEQVR4nO3NMQ0AAAgDsEmZf1VIwQQJT5P+zbQvIhaLxWKxWCwWi8VisVgsFt9ZSGgIamd/CvwAAAAASUVORK5CYII=', true));
quiz_add_quiz_question($imagequestion->id, $cloudquiz, 1);
for ($slot = 4; $slot <= 20; $slot++) {
    $item = $questiongenerator->create_question('multichoice', 'one_of_four', [
        'category' => $category->id, 'shuffleanswers' => 0,
        'questiontext' => ['text' => "Fixture batch question $slot", 'format' => FORMAT_PLAIN],
        'answer' => array_map(fn($label) => ['text' => $label, 'format' => FORMAT_PLAIN],
            ['Alpha', 'Bravo', 'Charlie', 'Delta', '']),
    ]);
    quiz_add_quiz_question($item->id, $cloudquiz, 1);
}
\mod_quiz\quiz_settings::create($cloudquiz->id)->get_grade_calculator()->recompute_quiz_sumgrades();
quiz_add_quiz_question($imagequestion->id, $securepractice, 1);
quiz_add_quiz_question($questions[2]->id, $securepractice, 1);
\mod_quiz\quiz_settings::create($securepractice->id)->get_grade_calculator()->recompute_quiz_sumgrades();

$restricted = $generator->create_module('quiz', [
    'course' => $course->id, 'name' => 'Fixture Restricted Quiz', 'browsersecurity' => 'securewindow',
    'timelimit' => 900, 'quizpassword' => 'fixture-exam-password',
]);
quiz_add_quiz_question($questions[2]->id, $restricted, 1);
\mod_quiz\quiz_settings::create($restricted->id)->get_grade_calculator()->recompute_quiz_sumgrades();
$seb = $generator->create_module('quiz', [
    'course' => $course->id, 'name' => 'Fixture Safe Exam Browser Quiz',
    'seb_requiresafeexambrowser' => \quizaccess_seb\settings_provider::USE_SEB_CONFIG_MANUALLY,
]);
quiz_add_quiz_question($questions[2]->id, $seb, 1);
\mod_quiz\quiz_settings::create($seb->id)->get_grade_calculator()->recompute_quiz_sumgrades();


$assignment = $generator->create_module('assign', [
    'course' => $course->id, 'name' => 'Fixture Assignment', 'intro' => '<p>Write a synthetic lab note.</p>',
    'introformat' => FORMAT_HTML, 'submissiondrafts' => 1, 'requiresubmissionstatement' => 0,
    'assignsubmission_onlinetext_enabled' => 1, 'assignsubmission_file_enabled' => 1,
    'assignsubmission_file_maxfiles' => 2, 'assignsubmission_file_maxsizebytes' => 1048576,
    'assignsubmission_file_filetypes' => '.txt',
]);

echo json_encode([
    'username' => $user->username, 'password' => $password, 'course' => (int) $course->id, 'courseName' => $course->fullname,
    'pdf' => $resource->cmid, 'page' => $page->cmid, 'book' => $book->cmid, 'quiz' => $quiz->cmid,
    'secureAiModule' => $securepractice->cmid, 'secureAiQuiz' => (int) $securepractice->id,
    'practiceModule' => $practice->cmid, 'practiceQuiz' => (int) $practice->id,
    'sequentialModule' => $sequential->cmid, 'sequentialQuiz' => (int) $sequential->id,
    'assignment' => $assignment->cmid, 'windowedQuiz' => $windowed->cmid
], JSON_THROW_ON_ERROR) . "\n";
