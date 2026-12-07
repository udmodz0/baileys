# AI Developer Guide: MessageBuilder (AIRich)

This guide is designed for AI models (LLMs) and developers to quickly understand and implement the `AIRich` message builder in the `@udmodz0/baileys` library.

## Core Concept
`AIRich` allows creating a single message bubble that can be surgically updated in real-time. It uses a "node-based" system where each content element (text, image, table) can be targeted by a unique `id`.

## Quick Reference for AI Prompting

### Initial Message
```typescript
const rich = new AIRich(conn)
    .setTitle('Title')
    .addText('Main Body', { id: 'root' })
    .setFooter('Footer');
await rich.send(jid);
```

### Appending Content
```typescript
rich.addText('New line at the bottom.');
await rich.sendEdit();
```

### Surgical Insertion
```typescript
// Inserts new text immediately after the node with id 'root'
rich.addText('Inserted Text', { insertAt: 'root', id: 'new_node' });
await rich.sendEdit();
```

### Dynamic Replacement (Media Loading)
```typescript
// 1. Show placeholder
rich.addImage('', { status: 'GENERATING', update_text: 'Wait...', id: 'my_img' });
await rich.sendEdit();

// 2. Replace with real content
rich.addImage('https://url.com/img.png', { replace: 'my_img' });
await rich.sendEdit();
```

### Deletion
```typescript
rich.delete('new_node');
await rich.sendEdit();
```

## Content Types Table

| Content Type | Parameters / Options |
| :--- | :--- |
| **Text** | `addText(text: string, { id?, insertAt?, replace? })` |
| **Image** | `addImage(url: string, { status?, update_text?, width?, height? })` |
| **Video** | `addVideo(url: string, { status?, estimatedTime?, autoFill? })` |
| **Code** | `addCode(lang: string, code: string)` |
| **HTML** | `addHtml(html: string, { trustedSources?, id?, insertAt?, replace? })` |
| **Table** | `addTable(data: string[][])` |
| **Pills** | `addSuggest(items: string[])` |
| **Widget** | `addWidget({ title, actions: [{ label, id }] })` |

## Best Practices
1.  **Use IDs**: Always assign an `id` to nodes you intend to replace or insert after.
2.  **Sequential Edits**: Call `await rich.sendEdit()` after each logical change to provide a "live" experience.
3.  **Error Handling**: Wrap in `try/catch` as network issues can fail an edit request.
