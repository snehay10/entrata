import { loader } from '@monaco-editor/react'
import * as monaco from './monaco/editorCore'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'

// Use the locally installed Monaco instead of loading it from a CDN:
// works offline and uses the patched dependency versions from package.json.
// Only the generic editor worker is needed (diff computation, links); the
// TypeScript language worker is left out because the app checks code on the server.
self.MonacoEnvironment = {
  getWorker() {
    return new EditorWorker()
  },
}

loader.config({ monaco })
