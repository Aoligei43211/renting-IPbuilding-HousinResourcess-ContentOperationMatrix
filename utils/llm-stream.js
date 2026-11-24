// OpenAI 兼容流式响应解析（纯函数，无 wx / 云依赖，便于单测）
//
// 背景（真机报错 "Cannot read properties of undefined (reading '0')"）：
// 旧实现直接写 chunk.choices[0]，但流里的 chunk 并不总是带 choices——
// 出错时网关可能返回 { error: {...} }，末尾可能只返回 usage，
// 一旦 choices 缺失就会抛 TypeError，把真正的失败原因（额度/模型不可用/内容过滤）盖掉。
//
// 现在统一：
//   1) 没有 choices 的 chunk 直接跳过，但 chunk.error 要抛成可读错误；
//   2) 兼容 delta.content 与 message.content 两种返回形态；
//   3) finish_reason=content_filter 明确提示被安全策略拦截；
//   4) 全程没有内容时抛出"模型没有返回内容"，而不是返回空字符串让上层静默失败。

function errorOf(chunk) {
  if (!chunk || !chunk.error) return '';
  var e = chunk.error;
  if (typeof e === 'string') return e;
  return e.message || e.msg || JSON.stringify(e);
}

async function readStreamContent(request, options) {
  var opts = options || {};
  var content = '';
  var usage = null;
  if (!request || typeof request[Symbol.asyncIterator] !== 'function') {
    throw new Error('模型请求未返回可读取的流，请检查云服务与模型配置');
  }
  for await (const chunk of request) {
    if (!chunk) continue;
    // 网关通常在最后一个 chunk 带 usage（且不带 choices），先留住再跳过
    if (chunk.usage && typeof chunk.usage === 'object') usage = chunk.usage;
    var choices = chunk.choices;
    if (!Array.isArray(choices) || !choices.length) {
      var em = errorOf(chunk);
      if (em) throw new Error('模型服务返回错误：' + em);
      continue;
    }
    var choice = choices[0] || {};
    var delta = choice.delta;
    if (delta && typeof delta.content === 'string' && delta.content) {
      content += delta.content;
    } else if (!content && choice.message && typeof choice.message.content === 'string') {
      // 少数兼容实现不按流式返回，直接给整段 message.content
      content = choice.message.content;
    }
    if (choice.finish_reason === 'content_filter') {
      throw new Error('生成内容被模型安全策略拦截，请换一个选题或补充要求后重试');
    }
  }
  var out = content.trim();
  if (!out) throw new Error(opts.emptyMessage || '模型没有返回内容，请重试；若持续出现，请在云端确认大模型额度与可用模型');
  if (usage && typeof opts.onUsage === 'function') {
    try { opts.onUsage(usage); } catch (e) {}
  }
  return out;
}

module.exports = { readStreamContent };
