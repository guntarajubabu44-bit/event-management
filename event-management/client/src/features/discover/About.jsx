import { Link } from 'react-router-dom'

function About() {
  return (
    <main className="public-info-page">
      <header className="explore-nav">
        <Link className="landing-brand" to="/">
          tickety<span>.</span>
        </Link>
        <nav>
          <Link to="/explore">Explore events</Link>
          <Link to="/contact">Contact</Link>
        </nav>
      </header>
      <section className="public-info-hero">
        <p className="eyebrow">A little more together</p>
        <h1>
          Make room for
          <br />
          <em>your moments.</em>
        </h1>
        <p>
          Tickety brings people and experiences together, helping event organizers and guests make
          plans worth remembering.
        </p>
      </section>
      <section className="info-values">
        <article>
          <span>01</span>
          <h2>Our mission</h2>
          <p>
            Make it easy for people across India to find events, celebrate together, and support the
            organizers who bring each gathering to life.
          </p>
        </article>
        <article>
          <span>02</span>
          <h2>Our vision</h2>
          <p>
            A welcoming home for every kind of gathering, from a neighbourhood workshop to a milestone
            celebration.
          </p>
        </article>
        <article>
          <span>03</span>
          <h2>Built for India</h2>
          <p>
            Local event discovery, Indian city and state details, rupee pricing, and payment options
            that suit the way people book here.
          </p>
        </article>
      </section>
      <section className="public-info-cta">
        <div>
          <h2>There’s something happening near you.</h2>
          <p>Find your next gathering, celebration, or new experience.</p>
        </div>
        <Link className="button" to="/explore">
          Explore events
        </Link>
      </section>
      <footer className="public-footer">
        <Link className="landing-brand" to="/">
          tickety<span>.</span>
        </Link>
        <span>Plan. Book. Celebrate.</span>
        <div>
          <Link to="/explore">Events</Link>
          <Link to="/contact">Contact</Link>
        </div>
      </footer>
    </main>
  )
}

export default About
