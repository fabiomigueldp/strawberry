import { FastifyPluginAsync } from 'fastify';

export const libraryRoutes: FastifyPluginAsync = async (fastify) => {
  // Get all movies
  fastify.get('/', async (request, reply) => {
    const movies = fastify.libraryService.getMovies();
    return { success: true, data: movies };
  });

  // Search movies
  fastify.get('/search', async (request, reply) => {
    const { q } = request.query as { q?: string };
    if (!q) {
      const movies = fastify.libraryService.getMovies();
      return { success: true, data: movies };
    }
    const movies = fastify.libraryService.searchMovies(q);
    return { success: true, data: movies };
  });

  // Filter by status
  fastify.get('/filter/:status', async (request, reply) => {
    const { status } = request.params as { status: string };
    const validStatuses = ['downloading', 'processing', 'ready', 'failed', 'needs_selection'];
    
    if (!validStatuses.includes(status)) {
      return reply.status(400).send({ 
        success: false, 
        error: 'Invalid status filter' 
      });
    }
    
    const movies = fastify.libraryService.filterByStatus(status as any);
    return { success: true, data: movies };
  });

  // Get movie details
  fastify.get('/:movieKey', async (request, reply) => {
    const { movieKey } = request.params as { movieKey: string };
    const manifest = await fastify.libraryService.getMovieManifest(movieKey);
    
    if (!manifest) {
      return reply.status(404).send({ 
        success: false, 
        error: 'Movie not found' 
      });
    }
    
    return { success: true, data: manifest };
  });

  // Delete movie
  fastify.delete('/:movieKey', async (request, reply) => {
    const { movieKey } = request.params as { movieKey: string };
    
    // Check if movie exists
    const movie = fastify.libraryService.getMovie(movieKey);
    if (!movie) {
      return reply.status(404).send({ 
        success: false, 
        error: 'Movie not found' 
      });
    }
    
    // Remove from index (actual file cleanup would be handled separately)
    await fastify.libraryService.removeMovie(movieKey);
    
    return { success: true };
  });

  // Reload library index from disk
  fastify.post('/reload', async (request, reply) => {
    await fastify.libraryService.reloadIndex();
    const movies = fastify.libraryService.getMovies();
    return { success: true, data: movies };
  });
};
