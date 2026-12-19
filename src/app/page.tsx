import Link from "next/link";

export default function Home() {
  return (
    <section>
      <nav className="mt-4">
        <ul className="mt-4 list-inside space-y-2">
          <li>
            <Link
              href="/compute-shader"
              className="text-blue-500 hover:underline"
            >
              Compute Shader Example
            </Link>
          </li>
          <li>
            <Link href="/slime" className="text-blue-500 hover:underline">
              Slime Simulation (compute shaders + TypeGPU)
            </Link>
          </li>
          <li>
            <Link href="/squares" className="text-blue-500 hover:underline">
              Squares (compute shader basics)
            </Link>
          </li>
          <li>
            <Link href="/life" className="text-blue-500 hover:underline">
              Game of Life (ping-pong buffers)
            </Link>
          </li>
          <li>
            <Link href="/ants" className="text-blue-500 hover:underline">
              Ant Colony (atomics + point rendering)
            </Link>
          </li>
          <li>
            <Link
              href="/render-shader"
              className="text-blue-500 hover:underline"
            >
              Render Shader Example
            </Link>
          </li>
        </ul>
      </nav>
    </section>
  );
}
