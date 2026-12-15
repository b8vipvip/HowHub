<?php
declare(strict_types=1);
require dirname(__DIR__) . '/app/bootstrap.php';
$pdo = database();
$guide = $pdo->query("SELECT * FROM guides WHERE slug='tcl-leiniao-kugou-account'")->fetch();
if (!$guide) throw new RuntimeException('首篇示例教程缺失');
if (substr_count($guide['body_html'], '<img ') !== 5) throw new RuntimeException('内置配图不是五张');
if (substr_count($guide['body_html'], '<h2>') !== 3) throw new RuntimeException('应当有三个步骤');
if (!str_contains($guide['body_html'], '不要用微信')) throw new RuntimeException('重要提示缺失');
if (!str_contains($guide['body_html'], '不要点微信图标绑定')) throw new RuntimeException('绑定提示缺失');
if (!str_contains(make_slug('绑定 酷狗 账号'), '绑定-酷狗-账号')) throw new RuntimeException('中文网址别名失败');
$dirty = '<p onclick="alert(1)">安全文本</p><script>alert(1)</script><img src="javascript:alert(1)"><a href="javascript:alert(1)">危险</a><a href="https://example.com">安全</a>';
$clean = sanitize_content($dirty);
foreach (['onclick', '<script', 'javascript:'] as $unsafe) {
    if (str_contains($clean, $unsafe)) throw new RuntimeException('未过滤危险内容 ' . $unsafe);
}
[$html, $toc] = render_with_toc($guide['body_html']);
if (count($toc) !== 3 || !str_contains($html, 'id="section-1"')) throw new RuntimeException('目录生成失败');
echo "HowHub smoke passed: seed / images / slug / sanitize / TOC\n";
// Published table accessibility regression.
$table = sanitize_content('<table><caption>Plan limits</caption><thead><tr><th scope="COL">Plan</th><th scope="other">Seats</th></tr></thead><tbody><tr><th scope="row">Basic</th><td scope="col">1</td></tr></tbody></table>');
foreach (['<caption>Plan limits</caption>', '<th scope="col">Plan</th>', '<th scope="row">Basic</th>', '<th>Seats</th>', '<td>1</td>'] as $expected) {
    if (!str_contains($table, $expected)) throw new RuntimeException('表格无障碍结构异常: ' . $expected);
}
// Asset migration and editor media class whitelist.
if (!$pdo->query("SELECT name FROM sqlite_master WHERE type='table' AND name='media_assets'")->fetchColumn()) throw new RuntimeException('素材表没有建立');
$img = sanitize_content('<figure><img src="/uploads/test/test.png" class="guide-img-small" style="position:absolute" onerror="x"></figure>');
if (!str_contains($img, 'class="guide-img-small"') || str_contains($img, 'onerror') || str_contains($img, 'style=')) throw new RuntimeException('图片尺寸或安全过滤异常');
if (str_contains(sanitize_content('<img src="/uploads/test.png" class="evil">'), 'class="evil"')) throw new RuntimeException('图片非白名单 class 进入正文');
$directory = HOWHUB_ROOT . '/public/uploads/ci-tests';
if (!is_dir($directory)) mkdir($directory, 0775, true);
$mockPath = $directory . '/tiny.gif';
file_put_contents($mockPath, base64_decode('R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='));
try {
    $asset = media_register($pdo, 'image', 'ci-tests/tiny.gif', 'tiny.gif', 'image/gif', filesize($mockPath));
    if ($asset['kind'] !== 'image' || !str_starts_with($asset['url'], '/uploads/')) throw new RuntimeException('素材注册不正确');
    $pdo->prepare('UPDATE guides SET cover_image=? WHERE id=?')->execute([$asset['url'], $guide['id']]);
    try {
        media_delete($pdo, (int)$asset['id']);
        throw new RuntimeException('删除在用素材应被阻止');
    } catch (RuntimeException $e) {
        if (!str_contains($e->getMessage(), '引用')) throw $e;
    }
    $pdo->prepare('UPDATE guides SET cover_image=? WHERE id=?')->execute([$guide['cover_image'], $guide['id']]);
    media_delete($pdo, (int)$asset['id']);
    if (file_exists($mockPath)) throw new RuntimeException('删除素材后物理文件仍存在');
} finally {
    $pdo->prepare('UPDATE guides SET cover_image=? WHERE id=?')->execute([$guide['cover_image'], $guide['id']]);
    @unlink($mockPath);
    @rmdir($directory);
}
echo "HowHub media smoke passed: migration / image sizing / safe delete\n";
$pdo->beginTransaction();
try {
    $pdo->prepare("INSERT INTO guides(title,slug,body_html,status) VALUES('附件引用匹配','ci-media-reference-check','<p><a href=\"/file/10\">下载</a></p>','published')")->execute();
    if (media_usage_published($pdo, '/file/1') !== 0 || media_usage_published($pdo, '/file/10') !== 1) {
        throw new RuntimeException('附件访问权限引用匹配不精确');
    }
} finally {
    $pdo->rollBack();
}

// Reuse mv3c's base URL contract and ensure API keys stay encrypted server-side.
foreach (['https://api.example.com/v1', 'http://127.0.0.1:8080/v1'] as $url) {
    if (ai_base_url($url) !== $url) throw new RuntimeException('AI 地址解析异常');
}
foreach (['http://api.example.com/v1', 'https://user:pass@example.com/v1', 'https://api.example.com/other', 'https://api.example.com/v1?key=abc'] as $bad) {
    try { ai_base_url($bad); throw new RuntimeException('错误接受危险地址'); }
    catch (InvalidArgumentException $e) { /* expected */ }
}
putenv('HOWHUB_AI_SECRET_KEY=' . str_repeat('ab', 32));
$secretText = 'sk-example-secret-test';
$encrypted = ai_encrypt($secretText);
if (str_contains($encrypted, $secretText) || ai_decrypt($encrypted) !== $secretText) throw new RuntimeException('AI 凭据加解密失败');
putenv('HOWHUB_AI_SECRET_KEY');

// The sample copied from Yuque uses ne-card, escaped angle brackets and five remote images.
$urls = [];
$markup = '\\<div class="ne-viewer-body">\\<ne-p>第一步：打开电视音乐会员页面\\</ne-p>';
for ($i = 0; $i < 5; ++$i) {
    $url = 'https://cdn.nlark.com/yuque/0/2025/png/example-' . ($i + 1) . '.png';
    $urls[] = $url;
    $markup .= '\\<ne-card>\\<img src="' . str_replace('://', '\\://', $url) . '">\\</ne-card>';
}
$markup .= '\\<script>document.cookie</script>\\<ne-p>不要用微信扫码\\</ne-p>\\</div>';
$source = import_prepare_source($markup);
if (count($source['images']) !== 5 || !str_contains($source['content'], '不要用微信') || str_contains($source['content'], 'document.cookie')) {
    throw new RuntimeException('网页源码解析未完整保留图片或没有剔除脚本');
}
foreach ($urls as $i => $url) {
    if ($source['images'][$i]['src'] !== $url || !str_contains($source['content'], '[[IMAGE_' . ($i + 1) . ']]')) {
        throw new RuntimeException('网页素材图片顺序/网址失真');
    }
}
$draft = import_safe_result([
    'title' => '电视音乐教程',
    'summary' => '演示步骤',
    'tags' => '雷鸟,酷狗',
    'body_html' => '<h2>第一步</h2><p>打开电视</p>' . implode('', array_map(static fn($n) => '<p>[[IMAGE_' . $n . ']]</p>', range(1, 5))),
], $source);
if (substr_count($draft['body'], '<img ') !== 5 || $draft['cover'] !== $urls[0]) throw new RuntimeException('AI 图文草稿缺图');
$dangerousDraft = import_safe_result([
    'title' => '安全教程', 'body_html' => '<script>alert(1)</script><h2>步骤</h2><p>内容文字</p><img src="https://attacker.example/sneak.png">[[IMAGE_1]]',
], $source);
if (str_contains($dangerousDraft['body'], 'attacker.example') || str_contains($dangerousDraft['body'], '<script')) {
    throw new RuntimeException('AI 模型输出绕过安全清理');
}
echo "HowHub AI import smoke passed: base URL / key encryption / five Yuque images / sanitization\n";

// Any supported webpage HTML, not just one editor's proprietary tags.
$generic = '<html><body><nav>无关导航</nav><main><article><h2>路由器操作指南</h2><p>按下设置键并等待指示灯</p><img data-original="https://example.com/router.png"><p>完成配置</p></article></main><footer>版权页脚</footer></body></html>';
$sourceGeneric = import_prepare_source($generic);
if (str_contains($sourceGeneric['content'], '无关导航') || count($sourceGeneric['images']) !== 1 ||
    $sourceGeneric['images'][0]['src'] !== 'https://example.com/router.png') {
    throw new RuntimeException('通用网页 HTML 提取失败');
}
$html = import_safe_html_output('<h2 style="color:#6753cc">操作教程</h2><p>请点击设置</p><figure>[[IMAGE_1]]</figure><script>alert(1)</script><a href="javascript:bad()">危险</a>', $sourceGeneric);
if (!str_contains($html, 'https://example.com/router.png') || str_contains($html, '<script') || str_contains($html, 'javascript:')) {
    throw new RuntimeException('生成 HTML 图片恢复或安全过滤失败');
}
try {
    import_safe_html_output('<h2>步骤</h2><p>丢失图片</p>', $sourceGeneric);
    throw new RuntimeException('应该拒绝缺少图片标记的 AI 输出');
} catch (RuntimeException $e) {
    if (!str_contains($e->getMessage(), '图片')) throw $e;
}
try {
    import_safe_html_output('<h2>步骤</h2><p>伪造图片</p><img src="https://evil.invalid/a.png">[[IMAGE_1]]', $sourceGeneric);
    throw new RuntimeException('应该拒绝 AI 伪造图片');
} catch (RuntimeException $e) {
    if (!str_contains($e->getMessage(), '图片')) throw $e;
}
$plain = import_prepare_source("先检查网络设置。\n接着重新启动设备。");
if ($plain['images'] !== [] || !str_contains($plain['content'], '重新启动')) throw new RuntimeException('普通文本无法导入');
if (!str_contains(import_safe_html_output('<h2>第一步</h2><p>重启设备</p>', $plain), '<h2>第一步</h2>')) throw new RuntimeException('无图片 HTML 整理失败');
echo "HowHub generic HTML import passed: CMS/WordPress-like HTML / plain text / images / safe markup\n";

// A partially loaded Yuque DOM must not silently lose image slots and must
// never let the language model invent URLs for unloaded images.
try {
    import_prepare_source('<div class="ne-viewer-body"><ne-p>绑定流程</ne-p><img src="https://cdn.nlark.com/yuque/demo.png"><img class="ne-image-hide"></div>');
    throw new RuntimeException('应拒绝缺少 src 的懒加载原图');
} catch (InvalidArgumentException $e) {
    if (!str_contains($e->getMessage(), '1 张图片') || !str_contains($e->getMessage(), 'src')) throw $e;
}
// URL validation must reject localhost, cloud metadata and custom ports
// before any network request can occur.
foreach (['http://127.0.0.1/latest/meta-data/', 'http://169.254.169.254/latest/meta-data/',
          'http://localhost/img.png', 'http://example.com:8080/img.png',
          'file:///etc/passwd'] as $bad) {
    try {
        media_remote_target($bad);
        throw new RuntimeException('意外接受不安全远程图片地址: ' . $bad);
    } catch (RuntimeException $e) {
        if (str_contains($e->getMessage(), '意外接受')) throw $e;
    }
}
$exampleImg = 'https://cdn.example.org/sample.gif';
$gif = base64_decode('R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=', true);
$local = media_localize_html($pdo,
    '<h2>测试图文</h2><p><img src="' . $exampleImg . '" alt="原图"></p>',
    null, static fn(string $url): string => $gif);
if ($local['localized_count'] !== 1 || $local['failed_count'] !== 0 ||
    str_contains($local['html'], $exampleImg) || !str_contains($local['html'], 'src="/uploads/') ||
    !str_contains($local['html'], 'alt="原图"')) {
    throw new RuntimeException('外链图片未真实下载/入库/替换');
}
preg_match('~src="(/uploads/[^"]+)"~', $local['html'], $match);
$stmt = $pdo->prepare('SELECT * FROM media_assets WHERE url=?');
$stmt->execute([$match[1] ?? '']);
$stored = $stmt->fetch();
if (!$stored || !is_file(media_file_path($stored)) || file_get_contents(media_file_path($stored)) !== $gif) {
    throw new RuntimeException('转存图片未写入素材库或原图内容不一致');
}
media_delete($pdo, (int)$stored['id']);
$failed = media_localize_html($pdo, '<p><img src="' . $exampleImg . '"></p>', null,
    static function (string $url): string { throw new RuntimeException('网络错误'); });
if ($failed['localized_count'] !== 0 || $failed['failed_count'] !== 1 ||
    !str_contains($failed['html'], $exampleImg) || !str_contains(implode('', $failed['transfer_errors']), '网络错误')) {
    throw new RuntimeException('远程图片转存失败时未保留原 URL 或返回诊断信息');
}
echo "HowHub remote media passed: lazy URL detection / SSRF / local storage / failure fallback\n";


// Source HTML is editable, but the sanitizer only retains supported style/color tokens.
$styled = sanitize_content('<h2 class="hh-step evil" style="color:#6144dd;background-color:#f2f1ff;font-size:23px;position:fixed;background-image:url(https://evil.invalid/a)">步骤</h2><img src="/uploads/photo.png" style="width:70%;position:absolute" onerror="x">');
foreach (['class="hh-step"','color:#6144dd','background-color:#f2f1ff','font-size:23px','width:70%'] as $allowed) {
    if (!str_contains($styled, $allowed)) throw new RuntimeException('富文本样式白名单丢失: ' . $allowed);
}
foreach (['evil','position:', 'background-image:', 'onerror=', 'evil.invalid'] as $blocked) {
    if (str_contains($styled, $blocked)) throw new RuntimeException('危险 CSS/属性通过: ' . $blocked);
}
$existing = '<div class="hh-step"><h2>第一步</h2><p>不要发送短信验证码</p><figure><img src="/uploads/one.png" alt="一"></figure><p>第二步</p><figure><img src="/uploads/two.png" class="guide-img-small"></figure></div>';
$prepared = ai_prepare_optimization($existing);
if (count($prepared['images']) !== 2 || !str_contains($prepared['html'], '[[HH_IMAGE_01]]') || str_contains($prepared['html'], '<img')) throw new RuntimeException('待优化原图占位失败');
$optimized = ai_safe_optimized_html([
    'body_html' => '<div class="hh-step"><h2 style="color:#6655dd">第一步</h2><p>不要发送短信验证码</p><figure>[[HH_IMAGE_01]]</figure><h2>第二步</h2><figure>[[HH_IMAGE_02]]</figure><script>alert(1)</script><img src="https://evil.invalid/forged.png"></div>',
    'image_sizes' => ['medium', 'full'],
], $prepared);
if (substr_count($optimized, '<img ') !== 2 || !str_contains($optimized, 'class="guide-img-medium"') || str_contains($optimized, '<script') || str_contains($optimized, 'evil.invalid')) throw new RuntimeException('优化后的 HTML 未保留图片/安全属性');
try {
    ai_safe_optimized_html(['body_html' => '<p>[[HH_IMAGE_02]] 再 [[HH_IMAGE_01]]</p>'], $prepared);
    throw new RuntimeException('应拒绝 AI 重新排序原图');
} catch (RuntimeException $e) {
    if (!str_contains($e->getMessage(), '图片') && !str_contains($e->getMessage(), '原图')) throw $e;
}
echo "HowHub source/AI optimize smoke passed: styles / source / image order / sanitization\n";

$linked = ai_prepare_optimization('<p>这里可以下载完整的<a href="/file/12">产品操作说明书</a>供用户查阅</p>');
try {
    ai_safe_optimized_html(['body_html' => '<p>说明书链接被删</p>'], $linked);
    throw new RuntimeException('应拒绝 AI 丢失原链接');
} catch (RuntimeException $e) {
    if (!str_contains($e->getMessage(), '链接')) throw $e;
}
