<template>
  <div class="app-shell">
    <aside class="app-side">
      <h1 class="app-title">简报编辑台</h1>
      <nav class="nav-list">
        <RouterLink v-for="item in navItems" :key="item.path" :to="item.path" class="nav-item">
          {{ item.label }}
        </RouterLink>
      </nav>
    </aside>
    <main class="app-main">
      <header class="app-head">
        <span class="head-desc">编辑部撰写内部简报，核对刊号与稿件标识后保存可重新打开。</span>
      </header>
      <RouterView :key="$route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
const navItems = [{ label: "运营概览", path: "/" }, { label: "简报稿件", path: "/article" }, { label: "版面编排", path: "/pagelayout" }, { label: "段落索引", path: "/paraindex" }, { label: "修订记录", path: "/revlog" }, { label: "清样审读", path: "/proofread" }, { label: "署名登记", path: "/signature" }, { label: "配图说明", path: "/figurenote" }, { label: "版本发行", path: "/publishver" }, { label: "格式规范", path: "/stylenorm" }, { label: "摘录授权", path: "/citeauth" }, { label: "审读分工", path: "/taskassign" }, { label: "勘误管理", path: "/erratum" }, { label: "刊期归档", path: "/filing" }, { label: "栏目安排", path: "/columnplan" }, { label: "预览审签", path: "/precheck" }, { label: "发布清单", path: "/pubchecklist" }, { label: "调试档案", path: "/debugfile" }, { label: "编务交接", path: "/shiftlog" }]
</script>
