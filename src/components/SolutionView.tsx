import { imageUrl, type Solution } from '../lib/api'

/** Official solution: optional text plus solution images. */
export default function SolutionView({ s }: { s: Solution }) {
  return (
    <div className="solution">
      {s.image_paths.map((p) => (
        <img key={p} src={imageUrl(p)} alt="פתרון" />
      ))}
      {s.solution.trim() && <p className="pre">{s.solution}</p>}
    </div>
  )
}
