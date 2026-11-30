const DIRECTIVE =
  /^\s*(eslint|@ts-|\/\s*<reference|@vitest-environment|@vite-ignore|prettier-ignore|c8 |istanbul |Stryker |[#@]__PURE__)/

export default {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      banned:
        'Comments are banned. Put the why in an ADR or in a name (see /delete-comment).',
    },
  },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (
            comment.type === 'Shebang' ||
            DIRECTIVE.test(comment.value) ||
            (comment.type === 'Block' && /^\s*globals?\s/.test(comment.value))
          )
            continue
          context.report({ loc: comment.loc, messageId: 'banned' })
        }
      },
    }
  },
}
