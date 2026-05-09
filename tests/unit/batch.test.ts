import { BatchTools } from '../../src/tools/batch';
import { BookStackClient } from '../../src/api/client';
import { ValidationHandler } from '../../src/validation/validator';
import { Logger } from '../../src/utils/logger';

jest.mock('../../src/api/client');
jest.mock('../../src/validation/validator');
jest.mock('../../src/utils/logger');

describe('BatchTools', () => {
  let batchTools: BatchTools;
  let mockClient: any;
  let mockValidator: any;
  let mockLogger: any;

  beforeEach(() => {
    mockClient = {
      createPage: jest.fn(),
      createChapter: jest.fn(),
    };

    mockValidator = {
      validateParams: jest.fn((params: any) => params),
      validateId: jest.fn((id: any) => Number(id)),
    };

    mockLogger = {
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };

    batchTools = new BatchTools(
      mockClient as BookStackClient,
      mockValidator as ValidationHandler,
      mockLogger as Logger
    );
  });

  describe('getTools', () => {
    it('should return 1 batch tool', () => {
      const tools = batchTools.getTools();
      expect(tools).toHaveLength(1);
      expect(tools[0].name).toBe('bookstack_batch_create_content');
    });
  });

  describe('bookstack_batch_create_content', () => {
    const getTool = (tools: ReturnType<BatchTools['getTools']>) =>
      tools.find(t => t.name === 'bookstack_batch_create_content')!;

    it('should create a single page successfully', async () => {
      mockClient.createPage.mockResolvedValue({ id: 10, slug: 'my-page' });

      const tool = getTool(batchTools.getTools());
      const result = await tool.handler({
        items: [{ type: 'page', name: 'My Page', book_id: 1, html: '<p>Hello</p>' }],
      }) as any;

      expect(result.total).toBe(1);
      expect(result.created).toBe(1);
      expect(result.failed).toBe(0);
      expect(result.results[0]).toMatchObject({
        index: 0,
        status: 'created',
        type: 'page',
        name: 'My Page',
        id: 10,
        slug: 'my-page',
      });
    });

    it('should create a page in a chapter when chapter_id is provided', async () => {
      mockClient.createPage.mockResolvedValue({ id: 20, slug: 'chapter-page' });

      const tool = getTool(batchTools.getTools());
      await tool.handler({
        items: [{ type: 'page', name: 'Chapter Page', chapter_id: 5, markdown: '# Hi' }],
      });

      expect(mockClient.createPage).toHaveBeenCalledWith(
        expect.objectContaining({ chapter_id: 5, markdown: '# Hi' })
      );
    });

    it('should create a chapter successfully', async () => {
      mockClient.createChapter.mockResolvedValue({ id: 30, slug: 'my-chapter' });

      const tool = getTool(batchTools.getTools());
      const result = await tool.handler({
        items: [{ type: 'chapter', name: 'My Chapter', book_id: 2, description: 'Desc' }],
      }) as any;

      expect(result.created).toBe(1);
      expect(mockClient.createChapter).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'My Chapter', book_id: 2, description: 'Desc' })
      );
    });

    it('should handle mixed pages and chapters in one batch', async () => {
      mockClient.createPage.mockResolvedValue({ id: 1, slug: 'p' });
      mockClient.createChapter.mockResolvedValue({ id: 2, slug: 'c' });

      const tool = getTool(batchTools.getTools());
      const result = await tool.handler({
        items: [
          { type: 'page', name: 'Page', book_id: 1, html: '<p/>' },
          { type: 'chapter', name: 'Chapter', book_id: 1 },
        ],
      }) as any;

      expect(result.total).toBe(2);
      expect(result.created).toBe(2);
      expect(result.failed).toBe(0);
    });

    it('should record per-item error on partial failure without aborting', async () => {
      mockClient.createPage
        .mockResolvedValueOnce({ id: 1, slug: 'ok' })
        .mockRejectedValueOnce(new Error('BookStack 500'));

      const tool = getTool(batchTools.getTools());
      const result = await tool.handler({
        items: [
          { type: 'page', name: 'Good', book_id: 1, html: '<p/>' },
          { type: 'page', name: 'Bad', book_id: 1, html: '<p/>' },
        ],
      }) as any;

      expect(result.created).toBe(1);
      expect(result.failed).toBe(1);
      expect(result.results[1]).toMatchObject({ status: 'error', error: 'BookStack 500' });
    });

    it('should throw when items array exceeds 50', async () => {
      const tool = getTool(batchTools.getTools());
      const items = Array.from({ length: 51 }, (_, i) => ({
        type: 'page',
        name: `Page ${i}`,
        book_id: 1,
        html: '<p/>',
      }));

      await expect(tool.handler({ items })).rejects.toThrow('maximum 50 items');
    });

    it('should return no_items status for empty array', async () => {
      const tool = getTool(batchTools.getTools());
      const result = await tool.handler({ items: [] }) as any;

      expect(result.status).toBe('no_items');
      expect(result.created).toBe(0);
    });

    it('should throw when chapter is missing book_id', async () => {
      const tool = getTool(batchTools.getTools());
      const result = await tool.handler({
        items: [{ type: 'chapter', name: 'Bad Chapter' }],
      }) as any;

      expect(result.failed).toBe(1);
      expect(result.results[0].error).toMatch('book_id is required');
    });

    it('should throw when page has neither book_id nor chapter_id', async () => {
      const tool = getTool(batchTools.getTools());
      const result = await tool.handler({
        items: [{ type: 'page', name: 'Orphan Page', html: '<p/>' }],
      }) as any;

      expect(result.failed).toBe(1);
      expect(result.results[0].error).toMatch('book_id or chapter_id');
    });

    it('should throw when page has neither html nor markdown', async () => {
      const tool = getTool(batchTools.getTools());
      const result = await tool.handler({
        items: [{ type: 'page', name: 'Empty Page', book_id: 1 }],
      }) as any;

      expect(result.failed).toBe(1);
      expect(result.results[0].error).toMatch('html or markdown');
    });

    it('should pass tags and priority to the created item', async () => {
      mockClient.createPage.mockResolvedValue({ id: 99, slug: 'tagged' });

      const tags = [{ name: 'Status', value: 'Draft' }];
      const tool = getTool(batchTools.getTools());
      await tool.handler({
        items: [{ type: 'page', name: 'Tagged', book_id: 1, html: '<p/>', tags, priority: 5 }],
      });

      expect(mockClient.createPage).toHaveBeenCalledWith(
        expect.objectContaining({ tags, priority: 5 })
      );
    });
  });
});
