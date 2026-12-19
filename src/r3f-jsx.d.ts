// react-three-fiber 8 declares its JSX elements on the global JSX namespace; the React 19 type
// definitions read them from React.JSX instead. This passes them through.
import type { ThreeElements } from '@react-three/fiber'

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements extends ThreeElements {}
  }
}
