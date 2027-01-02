---
layout: default
title: 关于
description: 关于 Jack Lab：介绍站点定位、长期维护的数据雷达、AI 专区、纯前端工具集与联系方式。
permalink: /about/
---

<section class="ab-page">
  <!-- 1. 极简杂志感首屏（去除了多余的「关于」横幅与站点数字墙） -->
  <header class="ab-hero">
    <div class="ab-hero__copy">
      <p class="ab-eyebrow">ABOUT · JACK LAB</p>
      <h1>观察世界，造点有趣的东西。</h1>
      <p class="ab-lead">你好，我是 Jack。这里汇集了日常持续追踪的数据雷达、前沿新事物、顺手好用的小工具，以及长期沉淀的思考与阅读笔记。</p>
      <div class="ab-actions">
        <a class="ab-pill ab-pill--primary" href="{{ site.baseurl }}/">返回工作台</a>
        <a class="ab-pill" href="https://github.com/AndreHu88" target="_blank" rel="noopener noreferrer">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 19c-4.5 1.4-4.5-2.5-6-3m12 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 19 4.77 5.07 5.07 0 0 0 18.91 1S17.73.65 15 2.48a13.38 13.38 0 0 0-7 0C5.27.65 4.09 1 4.09 1A5.07 5.07 0 0 0 4 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 8 18.13V22"/></svg>
          <span>GitHub</span>
        </a>
        <a class="ab-pill" href="mailto:huyong229@163.com">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>
          <span>Email</span>
        </a>
      </div>
    </div>
    <div class="ab-hero__media">
      <img src="{{ site.baseurl }}/images/jack-avatar.png" alt="Jack" class="ab-avatar" width="112" height="112">
    </div>
  </header>

  <!-- 2. 四个核心方向：纯排版序号，告别笨重图标方块 -->
  <section class="ab-pillars" aria-labelledby="ab-pillars-title">
    <div class="ab-sec-head">
      <h2 id="ab-pillars-title">我在持续关注什么</h2>
      <span>持续迭代，长期更新</span>
    </div>
    <div class="ab-pillars__grid">
      <article class="ab-pillar">
        <span class="ab-pillar__num">01</span>
        <h3>数据与周期</h3>
        <p>追踪中美股债、流动性、70城房价与人口慢变量，用真实数据观察变化。</p>
      </article>
      <article class="ab-pillar">
        <span class="ab-pillar__num">02</span>
        <h3>前沿与 AI</h3>
        <p>持续跟踪一线大模型定价、跨区订阅、主力工具发版与全球独立新品。</p>
      </article>
      <article class="ab-pillar">
        <span class="ab-pillar__num">03</span>
        <h3>顺手小工具</h3>
        <p>把高频的计算、文本与日常效率需求，做成打开即用、零干扰的小工具。</p>
      </article>
      <article class="ab-pillar">
        <span class="ab-pillar__num">04</span>
        <h3>长期与思考</h3>
        <p>将跨界阅读与实践经验整理成有边界、可验证、可复用的知识体系。</p>
      </article>
    </div>
  </section>

  <!-- 3. 全站目录索引：三栏杂志式极简列表，无冗余图标 -->
  <section class="ab-index" aria-labelledby="ab-index-title">
    <div class="ab-sec-head">
      <h2 id="ab-index-title">全站功能索引</h2>
      <span>按主题快速直达</span>
    </div>
    <div class="ab-index__cols">
      <div class="ab-index__col">
        <h3>数据雷达</h3>
        <nav aria-label="数据雷达">
          <a href="/brief/"><div><strong>今日早报</strong><small>多维晨读看板与一键导出</small></div><span aria-hidden="true">→</span></a>
          <a href="/pulse/"><div><strong>社区风向</strong><small>6 大精选热议与高分读书影视</small></div><span aria-hidden="true">→</span></a>
          <a href="/market/"><div><strong>市场看板</strong><small>温度计、中美股债与宽基估值</small></div><span aria-hidden="true">→</span></a>
          <a href="/housing/"><div><strong>70城房价</strong><small>15 年全周期走势与 LPR</small></div><span aria-hidden="true">→</span></a>
          <a href="/population/"><div><strong>人口看板</strong><small>新生儿、31 省与 36 城趋势</small></div><span aria-hidden="true">→</span></a>
          <a href="/travel/"><div><strong>拼假旅行雷达</strong><small>2027 拼假攻略与 10 国汇率分位</small></div><span aria-hidden="true">→</span></a>
        </nav>
      </div>

      <div class="ab-index__col">
        <h3>AI 与前沿</h3>
        <nav aria-label="AI 与前沿">
          <a href="/models/"><div><strong>AI 模型图谱</strong><small>原厂定价与能力速查</small></div><span aria-hidden="true">→</span></a>
          <a href="/models/cost/"><div><strong>AI 成本罗盘</strong><small>真实调用量月账单精算</small></div><span aria-hidden="true">→</span></a>
          <a href="/models/subscriptions/"><div><strong>AI 订阅汇率</strong><small>跨区实时汇率与最优月费</small></div><span aria-hidden="true">→</span></a>
          <a href="/releases/"><div><strong>工具动态</strong><small>主力 AI 与开发工具链发版</small></div><span aria-hidden="true">→</span></a>
          <a href="/indie/"><div><strong>掘金</strong><small>全球有趣的新产品与热门创意</small></div><span aria-hidden="true">→</span></a>
          <a href="/skills/"><div><strong>Skill 广场</strong><small>精选开源 Agent Skills</small></div><span aria-hidden="true">→</span></a>
          <a href="/models/jargon/"><div><strong>AI 黑话辞典</strong><small>每周热词与大白话翻译</small></div><span aria-hidden="true">→</span></a>
        </nav>
      </div>

      <div class="ab-index__col">
        <h3>工具与阅读</h3>
        <nav aria-label="工具与阅读">
          <a href="/tools/"><div><strong>实用工具箱</strong><small>{{ site.data.tools | size }} 款开箱即用的高频工具</small></div><span aria-hidden="true">→</span></a>
          <a href="/archive/"><div><strong>文章归档</strong><small>按时间与标签回看随笔</small></div><span aria-hidden="true">→</span></a>
          <a href="/topics/"><div><strong>知识库</strong><small>六大领域与专题路线</small></div><span aria-hidden="true">→</span></a>
        </nav>
      </div>
    </div>
  </section>

  <!-- 4. 轻盈收尾条 -->
  <footer class="ab-foot-cta">
    <div>
      <strong>从今天感兴趣的地方开始逛</strong>
      <p>两分钟看完今日早报，或直接进首页挑选想用的看板与工具。</p>
    </div>
    <div class="ab-foot-cta__btns">
      <a class="ab-pill ab-pill--primary" href="/brief/">看今日早报</a>
      <a class="ab-pill" href="/topics/">浏览知识库</a>
    </div>
  </footer>
</section>
