<?php
declare(strict_types=1);

namespace FreshRSS\Services\Reader;

use FreshRSS_Entry;

final class EntryPresenter {
	public const ENTRY_ID_MAX = '9223372036854775807';
	public const ENTRY_ID_PATTERN = '^[1-9][0-9]{0,18}$';

	/** @return numeric-string|null */
	public static function entryId(string $value): ?string {
		if (!ctype_digit($value) || preg_match('/' . self::ENTRY_ID_PATTERN . '/D', $value) !== 1 ||
			(strlen($value) === strlen(self::ENTRY_ID_MAX) && strcmp($value, self::ENTRY_ID_MAX) > 0)) {
			return null;
		}
		return $value;
	}

	/** @return array{id:string,feedId:int,title:string,author:string,date:int,read:bool,starred:bool,link:string,thumbnail:string,tags:list<string>} */
	public static function summary(FreshRSS_Entry $entry): array {
		$thumbnail = '';
		$thumb = $entry->thumbnail(true);
		if (is_array($thumb) && is_string($thumb['url'] ?? null) && $thumb['url'] !== '') {
			$candidate = html_entity_decode($thumb['url'], ENT_QUOTES | ENT_HTML5, 'UTF-8');
			if (preg_match('#^https?://#i', $candidate) === 1) {
				$thumbnail = $candidate;
			}
		}
		$tags = [];
		foreach ($entry->tags() as $tag) {
			$decoded = trim(html_entity_decode((string)$tag, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
			if ($decoded !== '') {
				$tags[] = $decoded;
			}
		}
		return [
			'id' => $entry->id(), 'feedId' => $entry->feedId(),
			'title' => html_entity_decode($entry->title(), ENT_QUOTES | ENT_HTML5, 'UTF-8'),
			'author' => html_entity_decode(implode(', ', $entry->authors()), ENT_QUOTES | ENT_HTML5, 'UTF-8'),
			'date' => (int)$entry->date(true), 'read' => $entry->isRead() ?? false, 'starred' => $entry->isFavorite() ?? false,
			'link' => html_entity_decode($entry->link(), ENT_QUOTES | ENT_HTML5, 'UTF-8'),
			'thumbnail' => $thumbnail,
			'tags' => array_values(array_unique($tags)),
		];
	}
}
