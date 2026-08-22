const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const state = {
  prompt: "",
  attachments: [],
  selectedWorkspaces: ["公共知识库"],
  selectedMCPs: [],
  mcpRequests: [],
  taskTimer: null,
  bannerIndex: 0,
};

const capabilities = [
  {
    id: "knowledge-answer", name: "知识库问答", category: "知识", status: "ready", statusText: "可直接使用", confirm: false,
    description: "基于企业知识返回带引用的答案。",
    input: "自然语言问题；可附产品名称或业务主题", output: "简明回答、引用片段和原文位置",
    source: "个人知识库、公共知识库", dependency: "企业知识检索服务",
    permission: "仅检索当前账号可见内容", prompt: "请基于企业知识库回答我的问题，并标注引用来源",
  },
  {
    id: "knowledge-search", name: "知识库搜索", category: "检索", status: "ready", statusText: "可直接使用", confirm: false,
    description: "从多类资料中查找文件和关键片段。",
    input: "关键词、主题、时间范围或文件类型", output: "相关文件列表、命中片段和来源链接",
    source: "PDF、Word、Excel、资讯、企微记录", dependency: "企业搜索与文档解析服务",
    permission: "继承知识库和原系统权限", prompt: "帮我搜索与这个主题相关的企业资料",
  },
  {
    id: "rag-document", name: "RAG 文档问答", category: "文档", status: "ready", statusText: "可直接使用", confirm: false,
    description: "围绕指定文档定位原文并回答。",
    input: "本地文件或知识库文档；具体问题", output: "带页码或段落定位的回答",
    source: "用户选择的本地文件、知识库文档", dependency: "文件解析与 RAG 服务",
    permission: "本地文件仅用于当前任务", prompt: "请阅读我选择的文档并回答问题，标注原文位置",
  },
  {
    id: "image-generate", name: "图像生成", category: "创作", status: "ready", statusText: "可直接使用", confirm: false,
    description: "根据文字或参考图生成和修改图像。",
    input: "文字描述；可选参考图、尺寸和风格", output: "PNG/JPG 图片和可继续修改的版本",
    source: "用户描述、上传的参考图", dependency: "企业图像生成服务",
    permission: "上传图片仅用于本次生成", prompt: "帮我生成一张业务宣传图片",
  },
  {
    id: "meeting", name: "会议管理", category: "办公", status: "confirm", statusText: "需要确认", confirm: true,
    description: "查询会议室并预订、修改或取消会议。",
    input: "时间、地点、参会人和会议方式", output: "可用会议室、会议邀请和日程记录",
    source: "个人日历、会议室资源和企业通讯录", dependency: "日历、会议室、腾讯会议系统",
    permission: "读取个人日历；变更前人工确认", prompt: "帮我查询并预订一个会议室",
  },
  {
    id: "web-search", name: "外部资讯检索", category: "检索", status: "pilot", statusText: "灰度可用", confirm: false,
    description: "检索外部实时资讯并保留网页来源。",
    input: "检索主题、时间范围和关注方向", output: "资讯摘要、网页链接和发布时间",
    source: "已授权的外部资讯与公开网页", dependency: "外部检索网关",
    permission: "按企业外部访问策略过滤", prompt: "帮我检索这个主题的最新外部资讯",
  },
  {
    id: "requirement", name: "需求管理", category: "协同", status: "pilot", statusText: "灰度可用", confirm: true,
    description: "把业务需求整理为任务、验收标准和交付记录。",
    input: "需求描述、附件、负责人和交付时间", output: "结构化需求、任务清单和验收记录",
    source: "用户输入、会议纪要和需求文档", dependency: "任务管理与文件交付服务",
    permission: "创建或变更任务前人工确认", prompt: "帮我把这项业务需求整理成可执行任务",
  },
];

const toast = (message) => {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  window.clearTimeout(el._timer);
  el._timer = window.setTimeout(() => el.classList.remove("show"), 2200);
};

const setPrompt = (value) => {
  const input = $("#promptInput");
  input.value = value;
  input.focus();
  input.dispatchEvent(new Event("input"));
};

const updateSendButton = () => {
  const hasText = $("#promptInput").value.trim().length > 0 || state.attachments.length > 0;
  $("#sendBtn").classList.toggle("ready", hasText);
};

const resizePromptInput = () => {
  const input = $("#promptInput");
  input.style.height = "auto";
  const nextHeight = Math.min(Math.max(input.scrollHeight, 112), 260);
  input.style.height = `${nextHeight}px`;
  input.style.overflowY = input.scrollHeight > 260 ? "auto" : "hidden";
};

const renderAttachments = () => {
  const list = $("#attachmentList");
  list.innerHTML = state.attachments.map((file, index) => `
    <span class="attachment-chip"><span>▤</span>${file.name}<button type="button" data-remove-file="${index}" aria-label="移除附件">×</button></span>
  `).join("");
  $$('[data-remove-file]').forEach((button) => {
    button.addEventListener("click", () => {
      state.attachments.splice(Number(button.dataset.removeFile), 1);
      renderAttachments();
      updateSendButton();
    });
  });
};

const showModal = ({ title, body, onConfirm }) => {
  $("#modalTitle").textContent = title;
  $("#modalBody").innerHTML = body;
  $("#modalBackdrop").classList.remove("hidden");
  $("#confirmModalBtn").onclick = () => {
    if (onConfirm) onConfirm();
    hideModal();
  };
};

const hideModal = () => $("#modalBackdrop").classList.add("hidden");

const mcpCatalog = {
  optional: [
    { name: "场外外汇平台 MCP", description: "查询当前用户权限内的场外外汇交易和成交信息" },
    { name: "衡泰外汇平台 MCP", description: "读取衡泰外汇业务数据和任务所需字段" },
    { name: "资金清算平台 MCP", description: "查询资金、清算状态和异常记录" },
  ],
  approval: [
    { name: "股权交易平台 MCP", description: "访问股权交易数据，涉及敏感业务信息" },
    { name: "Xbond 交易平台 MCP", description: "访问债券交易和报价信息，需要业务审批" },
    { name: "投资交易管理 MCP", description: "连接投资交易管理系统，需要专项授权" },
  ],
};

const updateMcpLabel = () => {
  $("#mcpLabel").textContent = state.selectedMCPs.length ? `已连接 ${state.selectedMCPs.length} 个 MCP` : "连接MCP";
};

const openMcpModal = () => {
  const body = `
    <p>选择本次任务可以调用的 MCP。连接后仍会按照当前用户在源系统中的权限读取数据。</p>
    <section class="mcp-section feature-card-pulse" style="--pulse-delay:0s">
      <div class="mcp-section-heading"><div><h3>可选</h3><p>当前账号可直接连接</p></div><span>${mcpCatalog.optional.length} 项</span></div>
      <div class="mcp-list">
        ${mcpCatalog.optional.map((item) => `
          <label class="mcp-option selectable">
            <input type="checkbox" value="${item.name}" data-mcp-select ${state.selectedMCPs.includes(item.name) ? "checked" : ""} />
            <span class="mcp-icon">M</span><span class="mcp-copy"><strong>${item.name}</strong><small>${item.description}</small></span><span class="mcp-availability">可用</span>
          </label>
        `).join("")}
      </div>
    </section>
    <section class="mcp-section approval-list feature-card-pulse" style="--pulse-delay:.18s">
      <div class="mcp-section-heading"><div><h3>需审批</h3><p>审批通过后才可连接</p></div><span>${mcpCatalog.approval.length} 项</span></div>
      <div class="mcp-list">
        ${mcpCatalog.approval.map((item) => {
          const requested = state.mcpRequests.includes(item.name);
          return `<div class="mcp-option approval-option"><span class="mcp-icon locked">锁</span><span class="mcp-copy"><strong>${item.name}</strong><small>${item.description}</small></span><button type="button" class="mcp-request-btn ${requested ? "requested" : ""}" data-request-mcp="${item.name}" ${requested ? "disabled" : ""}>${requested ? "审批中" : "申请启用"}</button></div>`;
        }).join("")}
      </div>
    </section>
  `;
  showModal({
    title: "连接MCP",
    body,
    onConfirm: () => {
      state.selectedMCPs = $$("#modalBody [data-mcp-select]:checked").map((input) => input.value);
      updateMcpLabel();
      toast(state.selectedMCPs.length ? `已连接 ${state.selectedMCPs.length} 个 MCP` : "本次任务未连接 MCP");
    },
  });
  $$("#modalBody [data-request-mcp]").forEach((button) => button.addEventListener("click", () => {
    const mcpName = button.dataset.requestMcp;
    if (!state.mcpRequests.includes(mcpName)) state.mcpRequests.push(mcpName);
    button.textContent = "审批中";
    button.disabled = true;
    button.classList.add("requested");
    toast(`已提交“${mcpName}”启用申请`);
  }));
};

const renderCapabilities = (filter = "all") => {
  const filtered = capabilities.filter((item) => {
    if (filter === "all") return true;
    if (filter === "confirm") return item.confirm;
    return item.status === filter;
  });
  $("#capabilityList").innerHTML = filtered.map((item, index) => `
    <article class="capability-card feature-card-pulse" style="--pulse-delay:${index * 0.12}s" data-capability-status="${item.status}">
      <div class="capability-card-head">
        <div class="capability-name"><span class="capability-icon">${item.category.slice(0, 1)}</span><div><span class="capability-category">${item.category}</span><h3>${item.name}</h3></div></div>
        <div class="capability-state"><span class="state-badge ${item.status}">${item.statusText}</span><span class="confirm-badge ${item.confirm ? "needed" : ""}">${item.confirm ? "操作前确认" : "无需确认"}</span></div>
      </div>
      <p class="capability-description">${item.description}</p>
      <div class="capability-fields">
        <div class="capability-field"><span>输入</span><p>${item.input}</p></div>
        <div class="capability-field"><span>输出</span><p>${item.output}</p></div>
        <div class="capability-field"><span>来源</span><p>${item.source}</p></div>
        <div class="capability-field"><span>依赖系统</span><p>${item.dependency}</p></div>
        <div class="capability-field permission-field"><span>权限</span><p>${item.permission}</p></div>
      </div>
      <div class="capability-card-footer"><button class="text-link capability-detail-btn" data-capability-detail="${item.id}">查看边界</button><button class="use-capability-btn" data-use-capability="${item.id}">立即使用 →</button></div>
    </article>
  `).join("") || `<div class="capability-empty">当前分类暂无能力。</div>`;
};

const openCapabilities = () => {
  renderCapabilities();
  $("#capabilityView").classList.remove("hidden");
  $("#taskWorkspace").classList.add("hidden");
  document.body.classList.add("capability-open");
  if (window.location.hash !== "#capabilities") window.history.replaceState(null, "", "#capabilities");
};

const closeCapabilities = () => {
  $("#capabilityView").classList.add("hidden");
  document.body.classList.remove("capability-open");
  if (window.location.hash === "#capabilities") window.history.replaceState(null, "", window.location.pathname);
};

const sourceModal = () => {
  const sources = ["个人知识库", "公共知识库", "本地文件", "外部知识库"];
  const body = `
    <p>选择本次任务可以检索和处理的工作范围。系统仍会按照用户权限过滤具体内容。</p>
    <div class="modal-options">
      ${sources.map((source) => `<label class="modal-option"><input type="checkbox" value="${source}" ${state.selectedWorkspaces.includes(source) ? "checked" : ""} /> <span>${source}</span></label>`).join("")}
    </div>
  `;
  showModal({
    title: "选择工作范围",
    body,
    onConfirm: () => {
      state.selectedWorkspaces = $$("#modalBody input:checked").map((input) => input.value);
      $("#knowledgeLabel").textContent = state.selectedWorkspaces.length ? `已选 ${state.selectedWorkspaces.length} 个范围` : "选择工作范围";
      toast(state.selectedWorkspaces.length ? "工作范围已更新" : "已清空本次工作范围");
    },
  });
};

const addKnowledgeModal = () => {
  showModal({
    title: "创建专属知识库",
    body: `
      <p>选择一种方式开始沉淀资料：</p>
      <div class="modal-options">
        <label class="modal-option"><input type="radio" name="knowledge-create" checked /> <span>上传本地文件</span></label>
        <label class="modal-option"><input type="radio" name="knowledge-create" /> <span>订阅可信外部来源</span></label>
        <label class="modal-option"><input type="radio" name="knowledge-create" /> <span>创建团队共享知识库</span></label>
      </div>
    `,
    onConfirm: () => toast("已创建知识库草稿，可继续添加资料"),
  });
};

const buildPlan = (prompt) => {
  const lower = prompt.toLowerCase();
  if (lower.includes("交易") || lower.includes("场外")) {
    return ["读取当前用户权限范围内的交易记录", "查询适用的交易规则和字段要求", "清洗、分类并汇总数据", "输出结果表和异常清单"];
  }
  if (lower.includes("报告") || lower.includes("月报") || lower.includes("总结")) {
    return ["识别任务所需的报告和资料", "提取重点信息并统一口径", "按目标模板组织内容", "生成可编辑报告并保留来源"];
  }
  if (lower.includes("产品") || lower.includes("基金") || lower.includes("公告")) {
    return ["检索产品、公告和相关知识库", "核对关键字段和更新时间", "整理成简明结果", "返回引用来源和可继续追问入口"];
  }
  return ["理解任务目标并生成执行计划", "准备相关文件和知识来源", "调用合适的工具完成处理", "交付结果并保留过程记录"];
};

const escapeHtml = (value) => value.replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[char]));

const renderEvidence = (prompt) => {
  const knowledge = [...state.selectedWorkspaces];
  const skills = [];
  const agents = [];
  const citations = [];
  if (prompt.includes("交易") || prompt.includes("场外")) {
    knowledge.push("交易规则知识库");
    skills.push("交易数据处理 Skill");
    agents.push("交易数据处理 Agent");
    citations.push(["场外交易业务规则", "第 3 章 · 数据处理要求"], ["当日交易记录", "当前用户权限范围 · 只读"]);
  } else if (prompt.includes("产品") || prompt.includes("基金") || prompt.includes("公告")) {
    knowledge.push("产品公告知识库");
    skills.push("产品信息检索 Skill");
    agents.push("产品查询 Agent");
    citations.push(["产品公告知识库", "最新公告 · 基本信息"], ["产品资料库", "产品要素 · 当前版本"]);
  } else if (prompt.includes("报告") || prompt.includes("月报") || prompt.includes("总结")) {
    knowledge.push("报告模板知识库");
    skills.push("文档整理 Skill");
    agents.push("报告整理 Agent");
    citations.push(["报告模板知识库", "标准模板 · 2026 版"], ["本地任务文件", "已授权附件范围"]);
  } else if (prompt.includes("市场") || prompt.includes("投研") || prompt.includes("解盘")) {
    knowledge.push("外部市场资讯");
    skills.push("市场分析 Skill");
    agents.push("投研分析 Agent");
    citations.push(["外部市场资讯", "今日市场数据 · 最新更新"], ["内部投研资料", "行业研究 · 已授权内容"]);
  } else {
    skills.push("通用任务整理 Skill");
    agents.push("任务执行 Agent");
    citations.push(["公共知识库", "与问题相关的检索结果"]);
  }
  if (state.attachments.length) knowledge.push(`本地文件（${state.attachments.length} 个）`);
  const groups = [
    ["资料", [...new Set(knowledge)]],
    ["Skill", [...new Set(skills)]],
    ["Agent", [...new Set(agents)]],
  ];
  if (state.selectedMCPs.length) groups.push(["已连接 MCP", [...state.selectedMCPs]]);
  $("#sourceList").innerHTML = groups.map(([label, items]) => `
    <div class="source-group"><div class="source-group-label">${label}</div>
      ${items.map((item) => `<div class="source-item"><span class="source-icon">▤</span><span>${item}</span><span class="match-mark">自动匹配</span></div>`).join("")}
    </div>
  `).join("");
  $("#evidenceCount").textContent = `${groups.reduce((sum, [, items]) => sum + items.length, 0)} 项`;
  $("#citationList").innerHTML = citations.map(([title, location], index) => `
    <button class="citation-item"><span class="citation-index">${index + 1}</span><span><strong>${title}</strong><small>${location}</small></span><span class="citation-arrow">→</span></button>
  `).join("");
  const files = state.attachments.length ? state.attachments : [{ name: prompt.includes("交易") ? "交易记录整理结果.xlsx" : "艾小夏任务结果.docx", size: 0 }];
  $("#fileCount").textContent = `${files.length} 个`;
  $("#filePreview").innerHTML = files.map((file) => `<button class="preview-file"><span class="preview-icon">▤</span><span><strong>${escapeHtml(file.name)}</strong><small>${file.size ? `${Math.max(1, Math.round(file.size / 1024))} KB` : "生成文件预览"}</small></span><span>查看</span></button>`).join("");
  const needsApproval = prompt.includes("交易") || prompt.includes("写入") || prompt.includes("提交") || prompt.includes("修改");
  $("#permissionText").textContent = needsApproval ? "当前结果仅供预览；涉及业务写入或提交时，需要人工审批确认。" : "已按当前用户权限检索，当前交付物不涉及高风险写入。";
  $("#approvalState").textContent = needsApproval ? "待确认" : "无需审批";
  $("#approvalState").classList.toggle("pending", needsApproval);
  $("#approvalBtn").classList.toggle("hidden", !needsApproval);
};

const startTask = (prompt) => {
  const cleanPrompt = prompt.trim() || "帮我整理一项工作";
  state.prompt = cleanPrompt;
  $("#workspaceTitle").textContent = cleanPrompt.length > 38 ? `${cleanPrompt.slice(0, 38)}…` : cleanPrompt;
  $("#taskWorkspace").classList.remove("hidden");
  renderEvidence(cleanPrompt);
  $("#taskStatus").textContent = "生成中";
  $("#taskStatus").className = "status-pill running";
  $("#resultContent").innerHTML = `<div class="empty-result">正在检索资料并生成可追溯的交付结果…</div>`;
  $("#versionTime").textContent = "正在生成";
  window.clearTimeout(state.taskTimer);
  state.taskTimer = window.setTimeout(() => {
    $("#taskStatus").textContent = "已完成";
    $("#taskStatus").className = "status-pill done";
    $("#resultContent").innerHTML = `
      <div class="result-card-title">交付结果摘要</div>
      <p class="result-summary">${escapeHtml(cleanPrompt)}</p>
      <ul class="result-card-list">
        <li>已结合当前工作范围完成资料检索和内容整理。</li>
        <li>关键结论均可在右侧“引用来源”中定位。</li>
        <li>生成文件支持预览、保存版本、导出和继续处理。</li>
      </ul>
    `;
    $("#versionTime").textContent = `V1 · ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;
    toast("交付结果已生成，证据和版本记录已同步");
  }, 1800);
};

// Navigation and sidebar
$("#sidebarToggle").addEventListener("click", () => {
  const collapsed = $("#sidebar").classList.toggle("collapsed");
  $("#sidebarToggle").title = collapsed ? "展开侧栏" : "收起侧栏";
});
$("#agentToggle").addEventListener("click", () => $("#agentSubnav").classList.toggle("hidden"));
$$('[data-nav]').forEach((button) => button.addEventListener("click", () => {
  $$('[data-nav]').forEach((item) => item.classList.remove("active"));
  button.classList.add("active");
  toast(`${button.textContent.trim()}入口已切换`);
}));
$$('.sub-nav-item').forEach((button) => button.addEventListener("click", () => {
  setPrompt(`帮我使用${button.textContent.trim()}完成一项工作`);
  toast(`已准备${button.textContent.trim()}任务`);
}));

$("#newChatBtn").addEventListener("click", () => {
  closeCapabilities();
  $("#promptInput").value = "";
  state.attachments = [];
  state.selectedMCPs = [];
  updateMcpLabel();
  renderAttachments();
  $("#taskWorkspace").classList.add("hidden");
  updateSendButton();
  toast("已开启新对话");
});
$("#workspaceBtn").addEventListener("click", () => {
  if ($("#taskWorkspace").classList.contains("hidden")) toast("最近工作区将在提交任务后显示");
  else $("#taskWorkspace").classList.remove("hidden");
});
$("#profileBtn").addEventListener("click", () => toast("个人中心正在准备中"));
$$('.history-item').forEach((button) => button.addEventListener("click", () => setPrompt(button.dataset.prompt)));

// Prompts and composer
$$('[data-prompt]').forEach((button) => button.addEventListener("click", () => setPrompt(button.dataset.prompt)));
$("#promptInput").addEventListener("input", () => {
  updateSendButton();
  resizePromptInput();
});
$("#composer").addEventListener("submit", (event) => {
  event.preventDefault();
  startTask($("#promptInput").value);
});
$("#attachBtn").addEventListener("click", () => $("#fileInput").click());
$("#fileInput").addEventListener("change", (event) => {
  state.attachments.push(...[...event.target.files]);
  renderAttachments();
  updateSendButton();
  if (event.target.files.length) toast(`已添加 ${event.target.files.length} 个文件`);
  event.target.value = "";
});
$("#knowledgeSelectBtn").addEventListener("click", sourceModal);
$("#mcpConnectBtn").addEventListener("click", openMcpModal);
$("#refreshPrompts").addEventListener("click", () => {
  const chips = $$("#promptChips button");
  const first = chips.shift();
  if (first) $("#promptChips").append(first);
  toast("已换一组推荐问题");
});

// Knowledge cards and modal
$$('.knowledge-card[data-source]').forEach((card) => card.addEventListener("click", () => {
  const source = card.dataset.source;
  const workspaceMap = {
    "资讯知识库": "公共知识库",
    "技术前沿": "公共知识库",
    "会议纪要": "个人知识库",
    "企业私聊": "个人知识库",
  };
  const workspace = workspaceMap[source] || source;
  if (!state.selectedWorkspaces.includes(workspace)) state.selectedWorkspaces.push(workspace);
  $("#knowledgeLabel").textContent = `已选 ${state.selectedWorkspaces.length} 个范围`;
  toast(`${workspace}已加入本次任务范围`);
}));
$("#addKnowledgeBtn").addEventListener("click", addKnowledgeModal);
$("#viewKnowledgeBtn").addEventListener("click", () => showModal({
  title: "我的知识库",
  body: `<p>当前可用 4 个知识库，内容会按用户权限和任务范围调用。</p><div class="modal-options"><div class="modal-option">▱ 资讯知识库 · 255 篇</div><div class="modal-option">▱ 技术前沿 · 73 篇</div><div class="modal-option">▱ 会议纪要 · 1 篇</div><div class="modal-option">＋ 创建专属知识库</div></div>`,
  onConfirm: () => toast("知识库信息已查看"),
}));
$("#assistantBanner").addEventListener("click", openCapabilities);

// Personal assistant capability catalog
$("#closeCapabilityBtn").addEventListener("click", closeCapabilities);
$("#capabilityAskBtn").addEventListener("click", () => {
  closeCapabilities();
  $("#promptInput").focus();
});
$("#capabilityTabs").addEventListener("click", (event) => {
  const button = event.target.closest("[data-capability-filter]");
  if (!button) return;
  $$("#capabilityTabs button").forEach((item) => item.classList.remove("active"));
  button.classList.add("active");
  renderCapabilities(button.dataset.capabilityFilter);
});
$("#capabilityList").addEventListener("click", (event) => {
  const useButton = event.target.closest("[data-use-capability]");
  if (useButton) {
    const item = capabilities.find((capability) => capability.id === useButton.dataset.useCapability);
    closeCapabilities();
    setPrompt(item.prompt);
    toast(`已选择“${item.name}”，请补充具体任务`);
    return;
  }
  const detailButton = event.target.closest("[data-capability-detail]");
  if (detailButton) {
    const item = capabilities.find((capability) => capability.id === detailButton.dataset.capabilityDetail);
    showModal({
      title: `${item.name} · 使用边界`,
      body: `<p><strong>可用状态：</strong>${item.statusText}</p><p><strong>权限边界：</strong>${item.permission}</p><p><strong>依赖系统：</strong>${item.dependency}</p><p><strong>确认要求：</strong>${item.confirm ? "执行变更前必须由用户确认。" : "仅检索或生成结果，不需要额外确认。"}</p>`,
      onConfirm: () => toast("已了解该能力的使用边界"),
    });
  }
});

// Workspace actions
$("#closeWorkspaceBtn").addEventListener("click", () => $("#taskWorkspace").classList.add("hidden"));
$("#saveResultBtn").addEventListener("click", () => toast("结果已保存到当前工作区（演示）"));
$("#editResultBtn").addEventListener("click", () => {
  $("#resultContent").contentEditable = "true";
  $("#resultContent").focus();
  toast("结果已进入编辑状态");
});
$("#exportResultBtn").addEventListener("click", () => toast("正在导出交付物（演示）"));
$("#continueTaskBtn").addEventListener("click", () => {
  $("#promptInput").value = `${state.prompt}，请继续补充并检查引用来源`;
  resizePromptInput();
  $("#promptInput").focus();
});
$("#viewVersionsBtn").addEventListener("click", () => toast("当前显示 V1，后续版本会保留在这里"));
$("#approvalBtn").addEventListener("click", () => {
  $("#approvalState").textContent = "已提交";
  $("#approvalState").classList.remove("pending");
  $("#approvalBtn").classList.add("hidden");
  toast("已提交审批，交付物保持只读");
});
$("#citationList").addEventListener("click", (event) => {
  const item = event.target.closest(".citation-item");
  if (item) toast("已定位到引用来源位置（演示）");
});
$("#filePreview").addEventListener("click", (event) => {
  const item = event.target.closest(".preview-file");
  if (item) toast("已打开文件预览（演示）");
});
$("#closeModalBtn").addEventListener("click", hideModal);
$("#cancelModalBtn").addEventListener("click", hideModal);
$("#modalBackdrop").addEventListener("click", (event) => { if (event.target.id === "modalBackdrop") hideModal(); });

// Lightweight banner rotation keeps the card alive without distracting motion.
const bannerCopies = [
  ["个人助手", "你说我做，\n艾小夏现在能干活了"],
  ["任务工作区", "资料、步骤和结果，\n都在一个任务里"],
  ["多系统协同", "从知识到文件，\n把工作真正做完"],
];
window.setInterval(() => {
  state.bannerIndex = (state.bannerIndex + 1) % bannerCopies.length;
  const [title, copy] = bannerCopies[state.bannerIndex];
  $(".banner-title").textContent = title;
  $(".banner-copy").innerHTML = copy.replace("\n", "<br />");
  $$(".banner-dots i").forEach((dot, index) => dot.classList.toggle("active", index === state.bannerIndex));
}, 5200);

updateSendButton();
if (window.location.hash === "#capabilities") openCapabilities();
