<?php
declare(strict_types=1);

define('HOWHUB_ROOT', dirname(__DIR__));
require HOWHUB_ROOT . '/app/security.php';
require HOWHUB_ROOT . '/app/views.php';

function setting(string $key, string $default = ''): string
{
    return $key === 'site_title' ? ($GLOBALS['site_brand_fixture'] ?? $default) : $default;
}

function render_brand_fixture(?string $name, bool $showHeader = true): string
{
    $GLOBALS['site_brand_fixture'] = $name;
    ob_start();
    page_start('Fixture', 'Fixture page', false, $showHeader);
    return (string)ob_get_clean();
}

$custom = render_brand_fixture('教程 "A" & B');
if (!str_contains($custom, '<a href="/" class="brand" aria-label="教程 &quot;A&quot; &amp; B 首页">')) {
    throw new RuntimeException('Homepage link name should use the escaped configured name');
}
if (!str_contains(render_brand_fixture(null), '<a href="/" class="brand" aria-label="HowHub 首页">')) {
    throw new RuntimeException('Homepage link name should retain the default brand');
}
if (str_contains(render_brand_fixture('测试', false), 'class="brand"')) {
    throw new RuntimeException('Header should remain absent when disabled');
}
echo "HowHub brand accessible label tests passed\n";
